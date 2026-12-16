"""
任务状态追踪系统 - API层
提供任务操作的高级接口
"""

import time
from typing import List, Optional, Dict

from models import Task, TaskRetryLog, TaskStatus, ErrorType
from storage import TaskStorage, get_storage


class TaskTrackerAPI:
    """任务追踪API"""
    
    def __init__(self, storage: TaskStorage = None):
        self.storage = storage or get_storage()
    
    # ==================== 任务生命周期 ====================
    
    def create_task(self, job_id: str, description: str = "", max_retries: int = 3) -> Task:
        """创建新任务"""
        task = Task(
            job_id=job_id,
            description=description,
            max_retries=max_retries
        )
        return self.storage.create_task(task)
    
    def start_task(self, task_id: str) -> Optional[Task]:
        """开始任务"""
        task = self.storage.get_task(task_id)
        if task:
            task.start()
            self.storage.update_task(task)
            return task
        return None
    
    def complete_task(self, task_id: str, output: str = "") -> Optional[Task]:
        """完成任务"""
        task = self.storage.get_task(task_id)
        if task:
            task.complete(output)
            self.storage.update_task(task)
            return task
        return None
    
    def fail_task(self, task_id: str, error_msg: str, error_type: str = ErrorType.UNKNOWN.value) -> Optional[Task]:
        """标记任务失败"""
        task = self.storage.get_task(task_id)
        if task:
            task.fail(error_msg, error_type)
            self.storage.update_task(task)
            return task
        return None
    
    def retry_task(self, task_id: str) -> Optional[Task]:
        """重试任务"""
        task = self.storage.get_task(task_id)
        if task and task.can_retry():
            # 记录重试日志
            log = TaskRetryLog(
                task_id=task_id,
                attempt_number=task.retry_count + 1,
                status="retrying",
                error_msg=task.error_msg,
                error_type=task.error_type
            )
            self.storage.add_retry_log(log)
            
            # 重置任务状态
            task.retry()
            self.storage.update_task(task)
            return task
        return None
    
    def auto_retry(self, task_id: str) -> Optional[Task]:
        """自动重试（带退避）"""
        task = self.storage.get_task(task_id)
        if task and task.can_retry():
            # 计算退避时间 (指数退避: 1s, 2s, 4s, 8s...)
            wait_seconds = 2 ** task.retry_count
            
            # 记录日志
            log = TaskRetryLog(
                task_id=task_id,
                attempt_number=task.retry_count + 1,
                status="retrying",
                error_msg=task.error_msg,
                error_type=task.error_type,
                wait_duration_ms=wait_seconds * 1000
            )
            self.storage.add_retry_log(log)
            
            # 等待（可选，由调用方控制）
            # time.sleep(wait_seconds)
            
            # 重置并返回
            task.retry()
            self.storage.update_task(task)
            return task
        return None
    
    # ==================== 查询接口 ====================
    
    def get_task(self, task_id: str) -> Optional[Task]:
        """获取任务详情"""
        return self.storage.get_task(task_id)
    
    def list_tasks(self, status: str = None, limit: int = 100) -> List[Task]:
        """列出任务"""
        return self.storage.list_tasks(status=status, limit=limit)
    
    def get_recent_tasks(self, hours: int = 24) -> List[Task]:
        """获取最近n小时的任务"""
        cutoff = time.time() - (hours * 3600)
        tasks = self.storage.list_tasks(limit=1000)
        return [t for t in tasks if t.created_at >= cutoff]
    
    def get_failed_tasks_for_retry(self) -> List[Task]:
        """获取可重试的失败任务"""
        return self.storage.get_failed_tasks()
    
    def get_retry_history(self, task_id: str) -> List[TaskRetryLog]:
        """获取重试历史"""
        return self.storage.get_retry_logs(task_id)
    
    # ==================== 统计接口 ====================
    
    def get_stats(self) -> Dict:
        """获取统计信息"""
        return self.storage.get_stats()
    
    def get_task_summary(self, task_id: str) -> Dict:
        """获取任务摘要"""
        task = self.storage.get_task(task_id)
        if not task:
            return {"error": "Task not found"}
        
        # 获取重试日志
        retry_logs = self.storage.get_retry_logs(task_id)
        
        # 计算耗时
        duration = None
        if task.started_at:
            end_time = task.completed_at or time.time()
            duration = end_time - task.started_at
        
        return {
            "id": task.id,
            "status": task.status,
            "description": task.description,
            "created_at": task.created_at,
            "started_at": task.started_at,
            "completed_at": task.completed_at,
            "duration_seconds": duration,
            "retry_count": task.retry_count,
            "max_retries": task.max_retries,
            "can_retry": task.can_retry(),
            "is_terminal": task.is_terminal(),
            "retry_history": [log.to_dict() for log in retry_logs]
        }


# 快捷函数
_api = None

def get_api() -> TaskTrackerAPI:
    """获取API实例（单例）"""
    global _api
    if _api is None:
        _api = TaskTrackerAPI()
    return _api
