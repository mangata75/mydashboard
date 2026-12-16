"""
任务状态追踪系统 - 数据模型
基于ERD设计实现
"""

import uuid
import time
from enum import Enum
from dataclasses import dataclass, field, asdict
from typing import Optional, List
import json


class TaskType(str, Enum):
    """任务类型"""
    LOCAL_BASH = "local_bash"
    LOCAL_AGENT = "local_agent"
    REMOTE_AGENT = "remote_agent"
    IN_PROCESS = "in_process"


class TaskStatus(str, Enum):
    """任务状态"""
    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"
    KILLED = "killed"


class TaskRetryStatus(str, Enum):
    """重试状态"""
    RETRYING = "retrying"
    SUCCESS = "success"
    FAILED = "failed"


class ErrorType(str, Enum):
    """错误类型"""
    NETWORK_TIMEOUT = "NetworkTimeout"
    API_RATE_LIMIT = "APIRateLimit"
    FILE_NOT_FOUND = "FileNotFound"
    PERMISSION_DENIED = "PermissionDenied"
    UNKNOWN = "Unknown"


@dataclass
class Task:
    """
    任务核心实体
    对应ERD中的Task实体
    """
    id: str = field(default_factory=lambda: Task.generate_id(TaskType.LOCAL_AGENT))
    job_id: str = ""  # 关联的定时任务ID
    type: str = TaskType.LOCAL_AGENT.value
    status: str = TaskStatus.PENDING.value
    description: str = ""
    output: Optional[str] = None
    output_file: Optional[str] = None
    error_msg: Optional[str] = None
    error_type: Optional[str] = None
    retry_count: int = 0
    max_retries: int = 3
    tool_use_id: Optional[str] = None
    started_at: Optional[float] = None
    completed_at: Optional[float] = None
    total_paused_ms: int = 0
    notified: bool = False
    created_at: float = field(default_factory=time.time)

    # 任务ID前缀映射
    PREFIX_MAP = {
        TaskType.LOCAL_BASH: "b",
        TaskType.LOCAL_AGENT: "a",
        TaskType.REMOTE_AGENT: "r",
        TaskType.IN_PROCESS: "t",
    }

    @staticmethod
    def generate_id(task_type: TaskType) -> str:
        """生成安全的任务ID (36^8 ≈ 2.8万亿组合)"""
        prefix = Task.PREFIX_MAP.get(task_type, "x")
        # 生成8位随机字符串 (36^8 组合)
        import random
        random_str = ''.join(random.choices('0123456789abcdefghijklmnopqrstuvwxyz', k=8))
        return f"{prefix}{random_str}"

    def to_dict(self) -> dict:
        """转换为字典"""
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> 'Task':
        """从字典创建"""
        return cls(**data)

    def is_terminal(self) -> bool:
        """是否处于终止状态"""
        return self.status in [TaskStatus.COMPLETED.value, TaskStatus.FAILED.value, TaskStatus.KILLED.value]

    def can_retry(self) -> bool:
        """是否可以重试"""
        return (self.status == TaskStatus.FAILED.value and 
                self.retry_count < self.max_retries)

    def start(self) -> None:
        """开始任务"""
        self.status = TaskStatus.RUNNING.value
        self.started_at = time.time()

    def complete(self, output: str = "") -> None:
        """完成任务"""
        self.status = TaskStatus.COMPLETED.value
        self.completed_at = time.time()
        self.output = output

    def fail(self, error_msg: str, error_type: str = ErrorType.UNKNOWN.value) -> None:
        """任务失败"""
        self.status = TaskStatus.FAILED.value
        self.completed_at = time.time()
        self.error_msg = error_msg
        self.error_type = error_type

    def kill(self) -> None:
        """终止任务"""
        self.status = TaskStatus.KILLED.value
        self.completed_at = time.time()

    def retry(self) -> None:
        """重试任务"""
        self.retry_count += 1
        self.status = TaskStatus.PENDING.value
        self.started_at = None
        self.completed_at = None
        self.error_msg = None


@dataclass
class TaskRetryLog:
    """
    重试日志
    对应ERD中的TaskRetryLog实体
    """
    id: str = field(default_factory=lambda: f"retry_{uuid.uuid4().hex[:12]}")
    task_id: str = ""
    attempt_number: int = 1
    status: str = TaskRetryStatus.RETRYING.value
    error_msg: Optional[str] = None
    error_type: Optional[str] = None
    wait_duration_ms: int = 0
    timestamp: float = field(default_factory=time.time)

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> 'TaskRetryLog':
        return cls(**data)


@dataclass
class ScheduledJob:
    """
    定时任务定义
    对应ERD中的ScheduledJob实体
    """
    id: str = ""
    name: str = ""
    schedule: str = ""  # cron表达式
    command: str = ""
    timeout: int = 900  # 秒
    is_enabled: bool = True
    priority: int = 5
    max_retries: int = 3
    notify_on: List[str] = field(default_factory=lambda: ["failure", "timeout"])
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    def to_dict(self) -> dict:
        return asdict(self)

    @classmethod
    def from_dict(cls, data: dict) -> 'ScheduledJob':
        return cls(**data)


# 预定义的定时任务
PREDEFINED_JOBS = {
    "news_briefing": {
        "name": "新闻简报",
        "schedule": "0 9 * * *",
        "command": "openclaw agent --message '执行新闻简报'",
        "timeout": 900,
        "notify_on": ["failure"]
    },
    "personality_analysis": {
        "name": "性格分析",
        "schedule": "0 20 * * *",
        "command": "openclaw agent --message '执行性格分析'",
        "timeout": 600,
        "notify_on": ["failure"]
    },
    "llm_course": {
        "schedule": "0 6 * * *",
        "timeout": 900,
        "notify_on": []
    }
}


if __name__ == "__main__":
    # 测试数据模型
    task = Task(
        job_id="news_briefing",
        type=TaskType.LOCAL_AGENT.value,
        description="新闻简报任务"
    )
    print("生成的任务ID:", task.id)
    print("任务状态:", task.status)
    print("任务数据:", json.dumps(task.to_dict(), indent=2, ensure_ascii=False))
