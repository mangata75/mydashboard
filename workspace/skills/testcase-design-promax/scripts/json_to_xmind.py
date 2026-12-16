#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
JSON to XMind 转换工具

调用方式:

    1. 命令行调用:
        python json_to_xmind.py -i input.json -o ./output.xmind

    参数说明:
        -i, --input     输入的JSON文件名称路径（必需）
        -o, --output    输出的XMind文件名称路径（必需）

    2. 作为模块导入:
        from json_to_xmind import json_to_xmind

        data = [
    {
        "title": "登录测试用例",
        "topic": {
            "title": "登录测试用例",
            "topics": [
                {
                    "title": "登录",
                    "markers": [
                        "tag-green"
                    ],
                    "topics": [
                        {
                            "title": "正确的用户名密码登录成功",
                            "markers": [
                                "priority-1"
                            ],
                            "topics": [
                                {
                                    "title": "用户已注册且状态正常",
                                    "markers": [
                                        "flag-green"
                                    ],
                                    "topics": [
                                        {
                                            "title": "输入正确的用户名",
                                            "markers": [
                                                "task-start"
                                            ],
                                            "topics": [
                                                {
                                                    "title": "用户名输入成功",
                                                    "markers": [
                                                        "task-done"
                                                    ]
                                                }
                                            ]
                                        },
                                        {
                                            "title": "输入正确的密码",
                                            "markers": [
                                                "task-start"
                                            ],
                                            "topics": [
                                                {
                                                    "title": "密码以密文显示",
                                                    "markers": [
                                                        "task-done"
                                                    ]
                                                }
                                            ]
                                        },
                                        {
                                            "title": "点击登录按钮",
                                            "markers": [
                                                "task-start"
                                            ],
                                            "topics": [
                                                {
                                                    "title": "登录成功，跳转至系统首页，显示用户信息",
                                                    "markers": [
                                                        "task-done"
                                                    ]
                                                }
                                            ]
                                        }
                                    ]
                                }
                            ]
                        }
                    ]
                }
            ]
        },
        "structure": "org.xmind.ui.logic.right"
    }
]
        json_to_xmind(data, "./output.xmind")


"""

import argparse
import json
import sys
import zipfile
import uuid
from pathlib import Path
from typing import List, Dict, Any


def _generate_uuid() -> str:
    """生成标准UUID"""
    return str(uuid.uuid4())


def _convert_topic(topic_data: Dict[str, Any]) -> Dict[str, Any]:
    """将自定义topic格式转换为XMind格式"""
    result = {
        "id": _generate_uuid(),
        "class": "topic",
        "title": topic_data.get("title", ""),
    }

    # 添加标记
    if "markers" in topic_data and topic_data["markers"]:
        result["markers"] = [{"markerId": m} for m in topic_data["markers"]]

    # 递归处理子主题
    if "topics" in topic_data and topic_data["topics"]:
        children = [_convert_topic(child) for child in topic_data["topics"]]
        result["children"] = {"attached": children}

    return result


def _create_sheets(data: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """创建sheets数组（跳过模板中的说明节点：无 topic 的项不生成画布）"""
    sheets = []

    for item in data:
        # 模板首个元素常是 _comment/_markers说明 之类的说明节点，跳过
        if "topic" not in item or not isinstance(item.get("topic"), dict):
            continue

        sheet = {
            "id": _generate_uuid(),
            "revisionId": _generate_uuid(),
            "class": "sheet",
            "title": item.get("title", "Sheet"),
            "rootTopic": _convert_topic(item["topic"]),
        }
        if "structure" in item:
            sheet["rootTopic"]["structureClass"] = item["structure"]

        sheets.append(sheet)

    return sheets


def json_to_xmind(data: List[Dict[str, Any]], output_path: str) -> str:
    """
    从JSON数据生成XMind文件

    Args:
        data: JSON数据，格式为包含sheet信息的列表
              每个sheet包含 title, topic(可选), structure(可选)
        output_path: 输出文件路径，以.xmind结尾

    Returns:
        生成的文件路径

    Example:
        >>> data = [
        ...     {
        ...         "title": "画布标题",
        ...         "topic": {
        ...             "title": "中心主题",
        ...             "topics": [
        ...                 {"title": "分支主题1", "markers": ["tag-green"]},
        ...                 {"title": "分支主题2", "topics": [{"title": "子主题"}]}
        ...             ]
        ...         },
        ...         "structure": "org.xmind.ui.logic.right"
        ...     }
        ... ]
        >>> json_to_xmind(data, "output.xmind")
        'output.xmind'
    """
    # 确保输出路径以.xmind结尾
    if not output_path.endswith('.xmind'):
        output_path += '.xmind'

    sheets = _create_sheets(data)

    manifest = {
        "file-entries": {
            "content.json": {"last-modified": "2024-01-01T00:00:00.000Z"},
            "metadata.json": {"last-modified": "2024-01-01T00:00:00.000Z"}
        }
    }

    metadata = {
        "creator": {"name": "XMind", "version": "24.0"},
        "version": "24.0"
    }

    # 写入XMind文件 (ZIP格式)
    with zipfile.ZipFile(output_path, 'w', zipfile.ZIP_DEFLATED) as zf:
        zf.writestr('content.json', json.dumps(sheets, ensure_ascii=False, indent=2))
        zf.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
        zf.writestr('metadata.json', json.dumps(metadata, ensure_ascii=False, indent=2))

    return output_path


def _parse_args() -> argparse.Namespace:
    """解析命令行参数"""
    parser = argparse.ArgumentParser(
        description="将JSON文件转换为XMind思维导图",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  python json_to_xmind.py -i testcases.json -o output.xmind

        """
    )

    parser.add_argument(
        "-i", "--input",
        type=str,
        required=True,
        help="输入的JSON文件路径（必需）"
    )

    parser.add_argument(
        "-o", "--output",
        type=str,
        required=True,
        help="输出的XMind文件路径（必需）"
    )

    return parser.parse_args()


def _load_json_file(file_path: str) -> List[Dict[str, Any]]:
    """加载并验证JSON文件"""
    path = Path(file_path)

    if not path.exists():
        raise FileNotFoundError(f"文件不存在: {file_path}")

    if not path.is_file():
        raise ValueError(f"路径不是文件: {file_path}")

    try:
        with open(path, 'r', encoding='utf-8') as f:
            data = json.load(f)
    except json.JSONDecodeError as e:
        raise ValueError(f"JSON解析错误: {e}")
    except Exception as e:
        raise ValueError(f"读取文件失败: {e}")

    if not isinstance(data, list):
        raise ValueError("JSON根元素必须是数组")

    return data


def main() -> int:
    """命令行入口"""
    args = _parse_args()

    try:
        data = _load_json_file(args.input)
        result_path = json_to_xmind(data, args.output)
        print(f"XMind文件已生成: {result_path}")
        return 0

    except FileNotFoundError as e:
        print(f"错误: {e}", file=sys.stderr)
        return 1

    except ValueError as e:
        print(f"错误: {e}", file=sys.stderr)
        return 1

    except Exception as e:
        print(f"未知错误: {e}", file=sys.stderr)
        return 1

   

if __name__ == "__main__":
    sys.exit(main())
