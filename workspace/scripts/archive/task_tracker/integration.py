#!/usr/bin/env python3
"""
任务追踪集成模块
供 retry-wrapper.sh 调用，用于记录任务状态
"""

import sys
import os
import json
from datetime import datetime

# 添加路径
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from api import get_api


def main():
    """主入口"""
    if len(sys.argv) < 2:
        print("用法: task-track.py <action> [args...]")
        sys.exit(1)
    
    action = sys.argv[1]
    api = get_api()
    
    try:
        if action == 'start':
            # task-track.py start <job_id> [description]
            job_id = sys.argv[2] if len(sys.argv) > 2 else "unknown"
            description = sys.argv[3] if len(sys.argv) > 3 else f"执行任务: {job_id}"
            
            task = api.create_task(job_id, description)
            api.start_task(task.id)
            
            print(f"TASK_ID={task.id}")
            print(f"✅ 任务已创建并开始: {task.id}")
            
        elif action == 'complete':
            # task-track.py complete <task_id> [output]
            task_id = sys.argv[2] if len(sys.argv) > 2 else None
            if not task_id:
                print("❌ 缺少task_id")
                sys.exit(1)
            
            output = sys.argv[3] if len(sys.argv) > 3 else ""
            task = api.complete_task(task_id, output)
            
            print(f"✅ 任务已完成: {task_id}")
            
        elif action == 'fail':
            # task-track.py fail <task_id> <error_msg> [error_type]
            task_id = sys.argv[2] if len(sys.argv) > 2 else None
            error_msg = sys.argv[3] if len(sys.argv) > 3 else "Unknown error"
            error_type = sys.argv[4] if len(sys.argv) > 4 else "Unknown"
            
            if not task_id:
                print("❌ 缺少task_id")
                sys.exit(1)
            
            task = api.fail_task(task_id, error_msg, error_type)
            
            if task and task.can_retry():
                print(f"⚠️ 任务失败，可重试: {task_id} (尝试 {task.retry_count}/{task.max_retries})")
            elif task:
                print(f"❌ 任务失败: {task_id}")
            else:
                print(f"⚠️ 任务不存在: {task_id}")
            
        elif action == 'retry':
            # task-track.py retry <task_id>
            task_id = sys.argv[2] if len(sys.argv) > 2 else None
            
            if not task_id:
                print("❌ 缺少task_id")
                sys.exit(1)
            
            task = api.retry_task(task_id)
            if task:
                print(f"✅ 任务已重试: {task_id}")
            else:
                print(f"❌ 无法重试任务: {task_id}")
                sys.exit(1)
                
        elif action == 'status':
            # task-track.py status [task_id]
            if len(sys.argv) > 2:
                task_id = sys.argv[2]
                summary = api.get_task_summary(task_id)
                print(json.dumps(summary, indent=2, ensure_ascii=False, default=str))
            else:
                stats = api.get_stats()
                print(json.dumps(stats, indent=2))
                
        else:
            print(f"❌ 未知动作: {action}")
            sys.exit(1)
            
    except Exception as e:
        print(f"❌ 错误: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)


if __name__ == '__main__':
    main()
