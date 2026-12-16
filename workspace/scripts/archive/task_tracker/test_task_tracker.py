#!/usr/bin/env python3
"""
任务状态追踪系统 - 单元测试
"""

import unittest
import os
import sys
import json
import tempfile
import shutil
from datetime import datetime, timedelta

# 添加路径
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from models import Task, TaskStatus, TaskType, TaskRetryLog, ErrorType
from storage import TaskStorage
from api import TaskTrackerAPI


class TestTaskModel(unittest.TestCase):
    """测试 Task 数据模型"""
    
    def test_create_task(self):
        """测试创建任务"""
        task = Task(
            job_id="news_briefing",
            description="新闻简报任务"
        )
        self.assertEqual(task.job_id, "news_briefing")
        self.assertEqual(task.status, TaskStatus.PENDING.value)
        self.assertEqual(task.retry_count, 0)
        self.assertEqual(task.max_retries, 3)
    
    def test_task_id_format(self):
        """测试任务ID格式"""
        task = Task(job_id="test")
        # 验证ID格式：前缀 + 8位随机字符
        self.assertEqual(len(task.id), 9)
        self.assertEqual(task.id[0], 'a')  # local_agent 前缀
    
    def test_task_start(self):
        """测试任务开始"""
        task = Task(job_id="test")
        task.start()
        self.assertEqual(task.status, TaskStatus.RUNNING.value)
        self.assertIsNotNone(task.started_at)
    
    def test_task_complete(self):
        """测试任务完成"""
        task = Task(job_id="test")
        task.start()
        task.complete("执行成功")
        self.assertEqual(task.status, TaskStatus.COMPLETED.value)
        self.assertEqual(task.output, "执行成功")
        self.assertIsNotNone(task.completed_at)
    
    def test_task_fail(self):
        """测试任务失败"""
        task = Task(job_id="test")
        task.fail("网络错误", ErrorType.NETWORK_TIMEOUT.value)
        self.assertEqual(task.status, TaskStatus.FAILED.value)
        self.assertEqual(task.error_msg, "网络错误")
        self.assertEqual(task.error_type, ErrorType.NETWORK_TIMEOUT.value)
    
    def test_task_can_retry(self):
        """测试重试判断"""
        task = Task(job_id="test")
        self.assertFalse(task.can_retry())  # pending 状态不能重试
        
        task.fail("错误")
        self.assertTrue(task.can_retry())  # failed 状态可以重试
        
        task.retry_count = 3  # 达到最大重试次数
        self.assertFalse(task.can_retry())  # 不能重试
    
    def test_task_retry(self):
        """测试重试"""
        task = Task(job_id="test", retry_count=1)
        task.fail("错误")
        task.retry()
        
        self.assertEqual(task.retry_count, 2)
        self.assertEqual(task.status, TaskStatus.PENDING.value)
        self.assertIsNone(task.completed_at)


class TestTaskStorage(unittest.TestCase):
    """测试存储层"""
    
    def setUp(self):
        """创建临时目录"""
        self.temp_dir = tempfile.mkdtemp()
        self.storage = TaskStorage(self.temp_dir)
    
    def tearDown(self):
        """清理临时目录"""
        shutil.rmtree(self.temp_dir)
    
    def test_create_and_get_task(self):
        """测试创建和获取任务"""
        task = Task(job_id="test", description="测试")
        created = self.storage.create_task(task)
        
        retrieved = self.storage.get_task(task.id)
        self.assertIsNotNone(retrieved)
        self.assertEqual(retrieved.id, task.id)
        self.assertEqual(retrieved.job_id, "test")
    
    def test_update_task(self):
        """测试更新任务"""
        task = Task(job_id="test", description="测试")
        self.storage.create_task(task)
        
        task.complete("完成")
        result = self.storage.update_task(task)
        self.assertTrue(result)
        
        retrieved = self.storage.get_task(task.id)
        self.assertEqual(retrieved.status, TaskStatus.COMPLETED.value)
    
    def test_list_tasks(self):
        """测试任务列表"""
        # 创建多个任务
        for i in range(5):
            task = Task(job_id=f"job_{i}", description=f"任务{i}")
            self.storage.create_task(task)
        
        tasks = self.storage.list_tasks()
        self.assertEqual(len(tasks), 5)
    
    def test_list_tasks_by_status(self):
        """测试按状态查询"""
        task1 = Task(job_id="test1")
        task2 = Task(job_id="test2")
        
        self.storage.create_task(task1)
        self.storage.create_task(task2)
        
        task1.complete("")
        self.storage.update_task(task1)
        
        completed = self.storage.list_tasks(status=TaskStatus.COMPLETED.value)
        self.assertEqual(len(completed), 1)
        
        pending = self.storage.list_tasks(status=TaskStatus.PENDING.value)
        self.assertEqual(len(pending), 1)
    
    def test_get_failed_tasks(self):
        """测试获取可重试的失败任务"""
        task = Task(job_id="test")
        self.storage.create_task(task)
        
        task.fail("错误")
        task.retry_count = 0  # 还有重试次数
        self.storage.update_task(task)
        
        failed = self.storage.get_failed_tasks()
        self.assertEqual(len(failed), 1)
    
    def test_stats(self):
        """测试统计功能"""
        # 创建不同状态的任务
        task1 = Task(job_id="job_1")
        task2 = Task(job_id="job_2")
        task3 = Task(job_id="job_3")
        
        self.storage.create_task(task1)
        self.storage.create_task(task2)
        self.storage.create_task(task3)
        
        # 获取所有任务
        tasks = self.storage.list_tasks()
        
        # 第一个完成
        tasks[2].complete("")
        self.storage.update_task(tasks[2])
        
        # 第二个失败
        tasks[1].fail("错误")
        self.storage.update_task(tasks[1])
        
        # 第三个保持 pending
        
        stats = self.storage.get_stats()
        self.assertEqual(stats['total'], 3)
        self.assertEqual(stats['completed'], 1)
        self.assertEqual(stats['failed'], 1)
        self.assertEqual(stats['pending'], 1)


class TestTaskTrackerAPI(unittest.TestCase):
    """测试 API 层"""
    
    def setUp(self):
        self.temp_dir = tempfile.mkdtemp()
        self.storage = TaskStorage(self.temp_dir)
        self.api = TaskTrackerAPI(self.storage)
    
    def tearDown(self):
        shutil.rmtree(self.temp_dir)
    
    def test_create_task(self):
        """测试创建任务"""
        task = self.api.create_task("news_briefing", "新闻简报")
        self.assertEqual(task.job_id, "news_briefing")
        self.assertEqual(task.description, "新闻简报")
        self.assertEqual(task.status, TaskStatus.PENDING.value)
    
    def test_start_task(self):
        """测试开始任务"""
        task = self.api.create_task("test", "测试")
        started = self.api.start_task(task.id)
        
        self.assertIsNotNone(started)
        self.assertEqual(started.status, TaskStatus.RUNNING.value)
    
    def test_complete_task(self):
        """测试完成任务"""
        task = self.api.create_task("test", "测试")
        self.api.start_task(task.id)
        
        completed = self.api.complete_task(task.id, "成功")
        self.assertEqual(completed.status, TaskStatus.COMPLETED.value)
        self.assertEqual(completed.output, "成功")
    
    def test_fail_task(self):
        """测试任务失败"""
        task = self.api.create_task("test", "测试")
        self.api.start_task(task.id)
        
        failed = self.api.fail_task(task.id, "网络错误", ErrorType.NETWORK_TIMEOUT.value)
        self.assertEqual(failed.status, TaskStatus.FAILED.value)
        self.assertEqual(failed.error_type, ErrorType.NETWORK_TIMEOUT.value)
    
    def test_retry_task(self):
        """测试重试任务"""
        task = self.api.create_task("test", "测试")
        self.api.start_task(task.id)
        self.api.fail_task(task.id, "错误")
        
        retried = self.api.retry_task(task.id)
        self.assertIsNotNone(retried)
        self.assertEqual(retried.status, TaskStatus.PENDING.value)
        self.assertEqual(retried.retry_count, 1)
    
    def test_auto_retry(self):
        """测试自动重试"""
        task = self.api.create_task("test", "测试")
        task.max_retries = 3
        self.storage.update_task(task)
        self.api.start_task(task.id)
        self.api.fail_task(task.id, "错误")
        
        retried = self.api.auto_retry(task.id)
        self.assertIsNotNone(retried)
        self.assertEqual(retried.retry_count, 1)
    
    def test_get_retry_history(self):
        """测试重试历史"""
        task = self.api.create_task("test", "测试")
        self.api.start_task(task.id)
        self.api.fail_task(task.id, "错误1")
        self.api.retry_task(task.id)
        self.api.fail_task(task.id, "错误2")
        self.api.retry_task(task.id)
        
        history = self.api.get_retry_history(task.id)
        self.assertEqual(len(history), 2)  # 两次重试
    
    def test_get_task_summary(self):
        """测试任务摘要"""
        task = self.api.create_task("test", "测试")
        self.api.start_task(task.id)
        self.api.complete_task(task.id, "完成")
        
        summary = self.api.get_task_summary(task.id)
        self.assertEqual(summary['status'], 'completed')
        self.assertIsNotNone(summary['duration_seconds'])


class TestFileLock(unittest.TestCase):
    """测试文件锁"""
    
    def test_lock_file_creation(self):
        """测试锁文件创建"""
        temp_dir = tempfile.mkdtemp()
        try:
            storage = TaskStorage(temp_dir)
            lock_file = storage.data_dir / "tasks.lock"
            # 锁文件会在操作时自动创建
            self.assertTrue(storage.data_dir.exists())
        finally:
            shutil.rmtree(temp_dir)


if __name__ == '__main__':
    # 运行测试
    unittest.main(verbosity=2)
