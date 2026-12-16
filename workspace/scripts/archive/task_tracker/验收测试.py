#!/usr/bin/env python3
"""
任务状态追踪系统 - 验收测试
"""

import sys
import os
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from api import get_api
from models import TaskStatus, ErrorType


def test_case(name, func):
    """执行测试用例"""
    try:
        result = func()
        if result:
            print(f"✅ {name}")
            return True
        else:
            print(f"❌ {name}")
            return False
    except Exception as e:
        print(f"❌ {name} - 异常: {e}")
        return False


def main():
    print("=" * 60)
    print("任务状态追踪系统 - 验收测试")
    print("=" * 60)
    print()
    
    api = get_api()
    results = []
    
    # 测试1: 创建任务
    def test_create_task():
        task = api.create_task("验收测试", "验收测试任务")
        return task and task.id and task.status == "pending"
    results.append(test_case("1. 创建任务", test_create_task))
    
    # 测试2: 启动任务
    task_id = api.list_tasks()[0].id
    def test_start_task():
        task = api.start_task(task_id)
        return task and task.status == "running"
    results.append(test_case("2. 启动任务", test_start_task))
    
    # 测试3: 完成任务
    def test_complete_task():
        task = api.complete_task(task_id, "验收测试完成")
        return task and task.status == "completed"
    results.append(test_case("3. 完成任务", test_complete_task))
    
    # 测试4: 创建失败任务
    def test_fail_task():
        task = api.create_task("失败测试", "测试失败场景")
        api.start_task(task.id)
        task = api.fail_task(task.id, "验收模拟错误", ErrorType.NETWORK_TIMEOUT.value)
        return task and task.status == "failed"
    results.append(test_case("4. 任务失败处理", test_fail_task))
    
    # 测试5: 重试功能
    failed_task = [t for t in api.list_tasks(status="failed")][0]
    def test_retry():
        task = api.retry_task(failed_task.id)
        return task and task.status == "pending" and task.retry_count == 1
    results.append(test_case("5. 任务重试", test_retry))
    
    # 测试6: 任务列表查询
    def test_list_tasks():
        tasks = api.list_tasks()
        return len(tasks) >= 3
    results.append(test_case("6. 任务列表查询", test_list_tasks))
    
    # 测试7: 按状态查询
    def test_filter_by_status():
        completed = api.list_tasks(status="completed")
        return len(completed) >= 1
    results.append(test_case("7. 按状态过滤", test_filter_by_status))
    
    # 测试8: 统计功能
    def test_stats():
        stats = api.get_stats()
        return stats["total"] >= 3 and "pending" in stats and "completed" in stats
    results.append(test_case("8. 任务统计", test_stats))
    
    # 测试9: 任务摘要
    def test_summary():
        task = api.list_tasks()[0]
        summary = api.get_task_summary(task.id)
        return "id" in summary and "status" in summary
    results.append(test_case("9. 任务摘要", test_summary))
    
    # 测试10: 重试历史
    def test_retry_history():
        task = [t for t in api.list_tasks() if t.retry_count > 0][0]
        history = api.get_retry_history(task.id)
        return len(history) >= 1
    results.append(test_case("10. 重试历史", test_retry_history))
    
    # 测试11: CLI命令可用
    def test_cli():
        return os.path.exists("scripts/task")
    results.append(test_case("11. CLI工具可用", test_cli))
    
    # 测试12: 数据持久化
    def test_persistence():
        import json
        with open("data/tasks/tasks.json") as f:
            data = json.load(f)
        return len(data) >= 3
    results.append(test_case("12. 数据持久化", test_persistence))
    
    print()
    print("=" * 60)
    passed = sum(results)
    total = len(results)
    print(f"验收结果: {passed}/{total} 通过")
    print("=" * 60)
    
    if passed == total:
        print("🎉 所有验收测试通过！")
        return 0
    else:
        print(f"⚠️ {total - passed} 项未通过")
        return 1


if __name__ == '__main__':
    sys.exit(main())
