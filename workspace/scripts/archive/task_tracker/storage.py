"""
任务状态追踪系统 - 存储层
支持JSON文件的CRUD操作和文件锁
"""

import os
import json
import time
import fcntl
from pathlib import Path
from typing import List, Optional, Dict
from datetime import datetime

from models import Task, TaskRetryLog, ScheduledJob, TaskStatus, PREDEFINED_JOBS


class FileLock:
    """文件锁上下文管理器"""
    
    def __init__(self, filepath: str):
        self.filepath = filepath
        self.fd = None
    
    def __enter__(self):
        self.fd = open(self.filepath + '.lock', 'w')
        fcntl.flock(self.fd.fileno(), fcntl.LOCK_EX)
        return self
    
    def __exit__(self, exc_type, exc_val, exc_tb):
        if self.fd:
            fcntl.flock(self.fd.fileno(), fcntl.LOCK_UN)
            self.fd.close()


class TaskStorage:
    """任务存储层"""
    
    def __init__(self, data_dir: str = None):
        if data_dir is None:
            self.data_dir = Path.home() / ".openclaw" / "workspace" / "data" / "tasks"
        else:
            self.data_dir = Path(data_dir)
        
        self.data_dir.mkdir(parents=True, exist_ok=True)
        
        self.tasks_file = self.data_dir / "tasks.json"
        self.retry_logs_file = self.data_dir / "retry_logs.json"
        self.jobs_file = self.data_dir / "scheduled_jobs.json"
        
        # 初始化文件
        self._init_files()
    
    def _init_files(self):
        """初始化存储文件"""
        if not self.tasks_file.exists():
            self._save_json(self.tasks_file, [])
        
        if not self.retry_logs_file.exists():
            self._save_json(self.retry_logs_file, [])
        
        if not self.jobs_file.exists():
            # 加载预定义任务
            jobs = []
            for job_id, config in PREDEFINED_JOBS.items():
                job = ScheduledJob(id=job_id, **config)
                jobs.append(job.to_dict())
            self._save_json(self.jobs_file, jobs)
    
    def _load_json(self, filepath: Path) -> list:
        """加载JSON文件"""
        try:
            with open(filepath, 'r', encoding='utf-8') as f:
                return json.load(f)
        except (FileNotFoundError, json.JSONDecodeError):
            return []
    
    def _save_json(self, filepath: Path, data):
        """保存JSON文件"""
        with open(filepath, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
    
    def _acquire_lock(self):
        """获取文件锁"""
        lock_file = self.data_dir / "tasks.lock"
        return FileLock(str(lock_file))
    
    # ==================== Task 操作 ====================
    
    def create_task(self, task: Task) -> Task:
        """创建新任务"""
        with self._acquire_lock():
            tasks = self._load_json(self.tasks_file)
            tasks.append(task.to_dict())
            self._save_json(self.tasks_file, tasks)
            return task
    
    def get_task(self, task_id: str) -> Optional[Task]:
        """获取单个任务"""
        tasks = self._load_json(self.tasks_file)
        for t in tasks:
            if t.get('id') == task_id:
                return Task.from_dict(t)
        return None
    
    def update_task(self, task: Task) -> bool:
        """更新任务"""
        with self._acquire_lock():
            tasks = self._load_json(self.tasks_file)
            for i, t in enumerate(tasks):
                if t.get('id') == task.id:
                    tasks[i] = task.to_dict()
                    self._save_json(self.tasks_file, tasks)
                    return True
            return False
    
    def delete_task(self, task_id: str) -> bool:
        """删除任务"""
        with self._acquire_lock():
            tasks = self._load_json(self.tasks_file)
            original_len = len(tasks)
            tasks = [t for t in tasks if t.get('id') != task_id]
            if len(tasks) < original_len:
                self._save_json(self.tasks_file, tasks)
                return True
            return False
    
    def list_tasks(self, 
                   status: str = None, 
                   job_id: str = None,
                   limit: int = 100) -> List[Task]:
        """查询任务列表"""
        tasks = self._load_json(self.tasks_file)
        
        result = []
        for t in tasks:
            if status and t.get('status') != status:
                continue
            if job_id and t.get('job_id') != job_id:
                continue
            result.append(Task.from_dict(t))
        
        # 按创建时间倒序
        result.sort(key=lambda x: x.created_at, reverse=True)
        return result[:limit]
    
    def get_tasks_by_status(self, status: str) -> List[Task]:
        """按状态查询任务"""
        return self.list_tasks(status=status)
    
    def get_failed_tasks(self) -> List[Task]:
        """获取失败的任务（可重试）"""
        tasks = self.list_tasks(status=TaskStatus.FAILED.value)
        return [t for t in tasks if t.can_retry()]
    
    def get_running_tasks(self) -> List[Task]:
        """获取运行中的任务"""
        return self.list_tasks(status=TaskStatus.RUNNING.value)
    
    # ==================== 重试日志操作 ====================
    
    def add_retry_log(self, log: TaskRetryLog) -> TaskRetryLog:
        """添加重试日志"""
        with self._acquire_lock():
            logs = self._load_json(self.retry_logs_file)
            logs.append(log.to_dict())
            self._save_json(self.retry_logs_file, logs)
            return log
    
    def get_retry_logs(self, task_id: str) -> List[TaskRetryLog]:
        """获取任务的重试日志"""
        logs = self._load_json(self.retry_logs_file)
        return [TaskRetryLog.from_dict(l) for l in logs if l.get('task_id') == task_id]
    
    # ==================== 定时任务操作 ====================
    
    def get_job(self, job_id: str) -> Optional[ScheduledJob]:
        """获取定时任务定义"""
        jobs = self._load_json(self.jobs_file)
        for j in jobs:
            if j.get('id') == job_id:
                return ScheduledJob.from_dict(j)
        return None
    
    def list_jobs(self) -> List[ScheduledJob]:
        """列出所有定时任务"""
        jobs = self._load_json(self.jobs_file)
        return [ScheduledJob.from_dict(j) for j in jobs]
    
    def update_job(self, job: ScheduledJob) -> bool:
        """更新定时任务"""
        with self._acquire_lock():
            jobs = self._load_json(self.jobs_file)
            for i, j in enumerate(jobs):
                if j.get('id') == job.id:
                    job.updated_at = time.time()
                    jobs[i] = job.to_dict()
                    self._save_json(self.jobs_file, jobs)
                    return True
            return False
    
    # ==================== 统计操作 ====================
    
    def get_stats(self) -> Dict:
        """获取任务统计"""
        tasks = self._load_json(self.tasks_file)
        
        stats = {
            "total": len(tasks),
            "pending": 0,
            "running": 0,
            "completed": 0,
            "failed": 0,
            "killed": 0,
        }
        
        for t in tasks:
            status = t.get('status', 'pending')
            if status in stats:
                stats[status] += 1
        
        # 计算今日任务
        today = datetime.now().strftime('%Y-%m-%d')
        stats["today"] = 0
        for t in tasks:
            created = datetime.fromtimestamp(t.get('created_at', 0)).strftime('%Y-%m-%d')
            if created == today:
                stats["today"] += 1
        
        return stats
    
    def cleanup_old_tasks(self, days: int = 30) -> int:
        """清理旧任务（保留天数）"""
        with self._acquire_lock():
            tasks = self._load_json(self.tasks_file)
            cutoff = time.time() - (days * 86400)
            
            original_len = len(tasks)
            tasks = [t for t in tasks if t.get('created_at', 0) > cutoff or 
                     t.get('status') in [TaskStatus.RUNNING.value]]
            
            self._save_json(self.tasks_file, tasks)
            return original_len - len(tasks)


# 快捷函数
_storage = None

def get_storage() -> TaskStorage:
    """获取存储实例（单例）"""
    global _storage
    if _storage is None:
        _storage = TaskStorage()
    return _storage
