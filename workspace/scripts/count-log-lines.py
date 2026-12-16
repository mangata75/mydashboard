#!/usr/bin/env python3
"""按本地日期(Asia/Shanghai)统计 OpenClaw JSON 日志文件的行数。

Gateway 的日志文件在进程启动时固定命名，不按天轮转，单个文件可能横跨多天。
因此不能直接用 wc -l 判断「昨天日志是否异常少」。

用法:
  count-log-lines.py <logfile> <YYYY-MM-DD> [pattern]

  pattern 为空或不传 → 统计该日全部行
  pattern 非空        → 只统计包含该子串的行

输出: 一个整数（出错时输出空并退出码 1）
"""
import sys
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=8))  # Asia/Shanghai


def main() -> int:
    if len(sys.argv) < 3:
        return 1
    path, day = sys.argv[1], sys.argv[2]
    pattern = sys.argv[3] if len(sys.argv) > 3 else ""

    try:
        start = datetime.strptime(day, "%Y-%m-%d").replace(tzinfo=TZ)
    except ValueError:
        return 1
    end = start + timedelta(days=1)

    n = 0
    try:
        with open(path, "r", errors="ignore") as f:
            for line in f:
                if pattern and pattern not in line:
                    continue
                i = line.find('"date":"')
                if i < 0:
                    continue
                raw = line[i + 8 : i + 40]
                j = raw.find('"')
                if j > 0:
                    raw = raw[:j]
                try:
                    dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
                except ValueError:
                    continue
                if start <= dt < end:
                    n += 1
    except OSError:
        return 1

    print(n)
    return 0


if __name__ == "__main__":
    sys.exit(main())
