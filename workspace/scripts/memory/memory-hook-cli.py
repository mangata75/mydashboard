#!/usr/bin/env python3
"""
OpenClaw 消息钩子接口 - v2.0
供 bash 脚本调用，集成到 OpenClaw 对话流程
"""

import sys
import os
import json
import argparse

# 添加路径
sys.path.insert(0, '/root/.openclaw/workspace')

from memory_automation.integration import (
    get_optimizer,
    on_user_message,
    on_ai_response,
    start_session,
    end_session,
    get_optimizer_stats
)


def handle_user_message(message: str) -> dict:
    """处理用户消息"""
    try:
        result = on_user_message(message)
        return {
            "success": True,
            "related_memories": result.get("related_memories", []),
            "memory_count": result.get("memory_count", 0),
            "compression": result.get("compression")
        }
    except Exception as e:
        return {"success": False, "error": str(e)}


def handle_ai_response(response: str) -> dict:
    """处理 AI 回复"""
    try:
        result = on_ai_response(response)
        return {"success": True}
    except Exception as e:
        return {"success": False, "error": str(e)}


def handle_start_session(user_id: str = "default") -> dict:
    """开始新会话"""
    try:
        session_id = start_session(user_id)
        return {"success": True, "session_id": session_id}
    except Exception as e:
        return {"success": False, "error": str(e)}


def handle_end_session() -> dict:
    """结束会话"""
    try:
        result = end_session()
        return {"success": True, "result": result}
    except Exception as e:
        return {"success": False, "error": str(e)}


def handle_get_stats() -> dict:
    """获取统计"""
    try:
        # 静默获取统计（不重新初始化，避免日志输出）
        import sys
        sys.path.insert(0, '/root/.openclaw/workspace/memory_automation')
        from integration import get_optimizer
        optimizer = get_optimizer()
        
        # 如果 session 未启动，自动启动
        if not optimizer.session:
            optimizer.start_new_session()
        
        stats = optimizer.get_stats()
        return {"success": True, "stats": stats}
    except Exception as e:
        return {"success": False, "error": str(e)}


def main():
    parser = argparse.ArgumentParser(description='OpenClaw Memory Hook v2.0')
    parser.add_argument('action', choices=[
        'user', 'ai', 'start', 'end', 'stats'
    ], help='操作类型')
    parser.add_argument('--message', '-m', help='消息内容')
    parser.add_argument('--user-id', '-u', default='default', help='用户ID')
    parser.add_argument('--output', '-o', choices=['json', 'silent'], default='json',
                       help='输出格式')
    
    args = parser.parse_args()
    
    # 执行对应操作
    if args.action == 'user':
        if not args.message:
            print(json.dumps({"error": "缺少 --message 参数"}), file=sys.stderr)
            sys.exit(1)
        result = handle_user_message(args.message)
    
    elif args.action == 'ai':
        if not args.message:
            print(json.dumps({"error": "缺少 --message 参数"}), file=sys.stderr)
            sys.exit(1)
        result = handle_ai_response(args.message)
    
    elif args.action == 'start':
        result = handle_start_session(args.user_id)
    
    elif args.action == 'end':
        result = handle_end_session()
    
    elif args.action == 'stats':
        result = handle_get_stats()
    
    else:
        result = {"error": "未知操作"}
    
    # 输出结果
    if args.output == 'json':
        print(json.dumps(result, ensure_ascii=False, indent=2))
    # silent 模式不输出
    
    sys.exit(0 if result.get("success") else 1)


if __name__ == "__main__":
    main()