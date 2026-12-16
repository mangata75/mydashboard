#!/usr/bin/env python3
"""
任务状态追踪系统 - 命令行接口
用法: task [status|retry|list|stats|help]
"""

import sys
import json
from datetime import datetime

from api import TaskTrackerAPI, get_api
from models import TaskStatus


def format_time(timestamp: float) -> str:
    """格式化时间戳"""
    if not timestamp:
        return "-"
    return datetime.fromtimestamp(timestamp).strftime('%m-%d %H:%M')


def format_duration(seconds: float) -> str:
    """格式化时长"""
    if not seconds:
        return "-"
    if seconds < 60:
        return f"{int(seconds)}s"
    elif seconds < 3600:
        return f"{int(seconds/60)}m"
    else:
        return f"{int(seconds/3600)}h{int((seconds%3600)/60)}m"


def cmd_status(api: TaskTrackerAPI, args: list):
    """查看任务状态"""
    if len(args) > 0 and not args[0].startswith('-'):
        # 查看特定任务
        task_id = args[0]
        summary = api.get_task_summary(task_id)
        if "error" in summary:
            print(f"❌ 错误: {summary['error']}")
            return 1
        
        print(f"\n📋 任务详情: {task_id}")
        print("-" * 50)
        print(f"状态: {summary['status']}")
        print(f"描述: {summary['description']}")
        print(f"创建: {format_time(summary['created_at'])}")
        print(f"开始: {format_time(summary['started_at'])}")
        print(f"完成: {format_time(summary['completed_at'])}")
        if summary['duration_seconds']:
            print(f"耗时: {format_duration(summary['duration_seconds'])}")
        print(f"重试: {summary['retry_count']}/{summary['max_retries']}")
        
        if summary['retry_history']:
            print(f"\n重试历史:")
            for log in summary['retry_history']:
                print(f"  第{log['attempt_number']}次: {log['status']} at {format_time(log['timestamp'])}")
        
        if summary['can_retry']:
            print(f"\n💡 可以重试: task retry {task_id}")
    else:
        # 列出所有任务
        limit = 20
        status = None
        
        for i, arg in enumerate(args):
            if arg == '--limit' and i + 1 < len(args):
                limit = int(args[i + 1])
            if arg == '--status' and i + 1 < len(args):
                status = args[i + 1]
        
        tasks = api.list_tasks(status=status, limit=limit)
        
        if not tasks:
            print("📭 暂无任务")
            return 0
        
        print(f"\n📋 任务列表 (显示最近{len(tasks)}个):")
        print("-" * 80)
        print(f"{'ID':<12} {'状态':<10} {'描述':<25} {'创建时间':<12} {'重试':<6}")
        print("-" * 80)
        
        for task in tasks:
            desc = (task.description[:22] + '...') if len(task.description) > 25 else task.description
            desc = desc or '-'
            print(f"{task.id:<12} {task.status:<10} {desc:<25} {format_time(task.created_at):<12} {task.retry_count}/{task.max_retries}")
        
        print(f"\n💡 查看详情: task status <task_id>")
        print(f"💡 查看失败任务: task status --status failed")


def cmd_retry(api: TaskTrackerAPI, args: list):
    """重试任务"""
    if not args:
        print("❌ 用法: task retry <task_id>")
        return 1
    
    task_id = args[0]
    task = api.retry_task(task_id)
    
    if task:
        print(f"✅ 任务已重置为待执行状态: {task_id}")
        print(f"   当前重试次数: {task.retry_count}/{task.max_retries}")
        return 0
    else:
        print(f"❌ 无法重试任务: {task_id}")
        print("   可能原因: 任务不存在、已完成、或已超过最大重试次数")
        return 1


def cmd_list(api: TaskTrackerAPI, args: list):
    """列出任务（简化版）"""
    return cmd_status(api, args)


def cmd_stats(api: TaskTrackerAPI, args: list):
    """显示统计"""
    stats = api.get_stats()
    
    print("\n📊 任务统计:")
    print("-" * 40)
    print(f"总任务数: {stats['total']}")
    print(f"今日任务: {stats['today']}")
    print("-" * 40)
    print(f"🟡 待执行: {stats['pending']}")
    print(f"🟢 运行中: {stats['running']}")
    print(f"✅ 已完成: {stats['completed']}")
    print(f"❌ 失败: {stats['failed']}")
    print(f"🚫 终止: {stats['killed']}")
    
    # 可重试任务
    if stats['failed'] > 0:
        failed_tasks = api.get_failed_tasks_for_retry()
        if failed_tasks:
            print(f"\n💡 有 {len(failed_tasks)} 个任务可以重试")


def cmd_help():
    """显示帮助"""
    print("""
📋 任务状态追踪系统

用法:
  task status [task_id] [--limit N] [--status STATUS]  查看任务状态
  task retry <task_id>                                 重试失败任务
  task stats                                           显示统计
  task help                                            显示帮助

状态类型:
  pending    - 待执行
  running    - 运行中
  completed  - 已完成
  failed     - 失败
  killed     - 已终止

示例:
  task status                    列出最近20个任务
  task status --limit 50         列出最近50个任务
  task status --status failed    列出失败任务
  task status aiq6pklwz          查看特定任务详情
  task retry aiq6pklwz           重试失败任务
""")


def main():
    """主入口"""
    if len(sys.argv) < 2:
        cmd_help()
        return 0
    
    cmd = sys.argv[1]
    args = sys.argv[2:]
    
    api = get_api()
    
    try:
        if cmd == 'status':
            return cmd_status(api, args)
        elif cmd == 'retry':
            return cmd_retry(api, args)
        elif cmd == 'list':
            return cmd_list(api, args)
        elif cmd == 'stats':
            return cmd_stats(api, args)
        elif cmd == 'help':
            cmd_help()
            return 0
        else:
            print(f"❌ 未知命令: {cmd}")
            cmd_help()
            return 1
    except Exception as e:
        print(f"❌ 错误: {e}")
        return 1


if __name__ == '__main__':
    sys.exit(main())
