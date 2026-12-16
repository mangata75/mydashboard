#!/usr/bin/env python3
"""
思维导图生成器 - 将内容转换为 PNG 思维导图
使用 PlantUML 生成
"""

import os
import sys
import json
import requests
from requests.auth import HTTPBasicAuth
from datetime import datetime

# WebDAV 配置
def load_config():
    config_path = os.path.expanduser('~/.config/obsidian/config.json')
    if os.path.exists(config_path):
        with open(config_path) as f:
            return json.load(f)
    return {}

def get_webdav_auth():
    config = load_config()
    return HTTPBasicAuth(
        config.get('username', '690132010@qq.com'),
        config.get('password', 'anv75zqtq8e86vck')
    )

def get_webdav_url():
    config = load_config()
    base = config.get('webdav_url', 'https://dav.jianguoyun.com/dav/').rstrip('/')
    vault = config.get('vault_name', 'MyNotes')
    return base, vault

def generate_mindmap_png(items: list, title: str, output_path: str) -> bool:
    """生成思维导图 PNG - items 是 [[一级], [二级, 二级], [三级]] 格式"""
    
    # 构建 PlantUML 思维导图
    puml = '@startmindmap\n'
    puml += '* ' + title.replace(':', '::') + '\n'
    
    # 遍历项目
    for item in items:
        if isinstance(item, list) and len(item) >= 2:
            # 有子项 - item[0] 是主项，item[1:] 是子项
            parent = str(item[0]).replace(':', '::')
            puml += '** ' + parent + '\n'
            for sub in item[1:]:
                # sub 可能是字符串或列表
                if isinstance(sub, str):
                    sub_text = sub.replace(':', '::')
                    puml += '*** ' + sub_text + '\n'
                elif isinstance(sub, list):
                    for s in sub:
                        if isinstance(s, str):
                            sub_text = s.replace(':', '::')
                            puml += '*** ' + sub_text + '\n'
        elif isinstance(item, str):
            # 单独的项
            text = item.replace(':', '::')
            puml += '** ' + text + '\n'
    
    puml += '@endmindmap\n'
    
    # 写入临时文件 - 使用整数时间戳避免路径问题
    import time
    timestamp = int(time.time() * 1000)
    tmp_puml = f'/tmp/mindmap_{timestamp}.puml'
    tmp_dir = '/tmp'
    tmp_png = os.path.join(tmp_dir, os.path.basename(output_path))
    
    with open(tmp_puml, 'w', encoding='utf-8') as f:
        f.write(puml)
    
    print(f"[DEBUG] PlantUML:\n{puml}")
    print(f"[DEBUG] Puml: {tmp_puml}, Png: {tmp_png}")
    
    # 生成 PNG
    result = os.system(f'plantuml -png "{tmp_puml}" -o {tmp_dir}')
    
    # 清理临时文件
    if os.path.exists(tmp_puml):
        os.remove(tmp_puml)
    
    # 检查生成的文件
    generated_png = f'/tmp/mindmap_{timestamp}.png'
    success = os.path.exists(generated_png)
    
    if success:
        # 移动到目标路径
        if output_path != generated_png:
            import shutil
            shutil.move(generated_png, output_path)
    
    print(f"[DEBUG] 生成结果: {result}, 文件存在: {success}")
    return success

def upload_to_webdav(local_path: str, remote_path: str) -> bool:
    """上传文件到 WebDAV"""
    base_url, vault_name = get_webdav_url()
    auth = get_webdav_auth()
    
    # 检查并创建目录
    folder_parts = remote_path.split('/')
    if len(folder_parts) > 1:
        # 创建所有父目录
        for i in range(len(folder_parts) - 1):
            folder = '/'.join(folder_parts[:i+1])
            folder_url = f"{base_url}/{vault_name}/{folder}"
            try:
                resp = requests.request('MKCOL', folder_url, auth=auth, timeout=30)
            except:
                pass
    
    full_url = f"{base_url}/{vault_name}/{remote_path}"
    
    with open(local_path, 'rb') as f:
        data = f.read()
    
    resp = requests.put(full_url, auth=auth, data=data, timeout=60)
    print(f"[DEBUG] 上传状态: {resp.status_code}")
    return resp.status_code in [200, 201, 204]

def create_mindmap_from_text(content: str, title: str, folder: str = "思维导图") -> str:
    """从文本内容创建思维导图并上传到坚果云"""
    
    # 解析内容为层级结构
    lines = content.strip().split('\n')
    items = []
    current_main = None
    
    for line in lines:
        line = line.strip()
        if not line:
            continue
        
        # 移除 markdown 标题符号
        line = line.lstrip('#').strip()
        
        if '-' in line or '·' in line:
            # 子项
            sub_items = line.lstrip('-·').strip()
            if current_main:
                if isinstance(current_main, list):
                    current_main.append(sub_items)
                else:
                    current_main = [current_main, sub_items]
                    items.append(current_main)
                    current_main = None
        else:
            # 主项
            if current_main and isinstance(current_main, str):
                items.append(current_main)
            current_main = line
    
    if current_main:
        items.append(current_main)
    
    print(f"[DEBUG] 解析的项: {items}")
    
    return create_mindmap(items, title, folder)

def create_mindmap(items: list, title: str, folder: str = "思维导图") -> str:
    """创建思维导图并上传到坚果云"""
    
    # 生成文件名
    date_str = datetime.now().strftime('%Y%m%d')
    safe_title = ''.join(c for c in title if c.isalnum() or c in ' -_').strip()[:20]
    filename = f"{date_str}_{safe_title}.png"
    
    # 本地临时路径
    tmp_path = f"/tmp/{filename}"
    
    # 生成思维导图
    print(f"生成思维导图: {title}")
    success = generate_mindmap_png(items, title, tmp_path)
    
    if not success:
        print("生成失败")
        return None
    
    # 上传到坚果云
    print(f"上传到坚果云: {folder}/{filename}")
    remote_path = f"{folder}/{filename}"
    upload_success = upload_to_webdav(tmp_path, remote_path)
    
    # 清理本地文件
    if os.path.exists(tmp_path):
        os.remove(tmp_path)
    
    if upload_success:
        return remote_path
    return None

def test_mindmap():
    """测试思维导图生成"""
    # 格式: [主项, [子项1, 子项2, ...]]
    test_items = [
        ["什么是知识金字塔", ["核心层: 概念、原理、思维模型", "次要层: 方法论、技巧", "素材层: 案例、数据"]],
        ["价值判断", ["1年后测试法: 1年后有用吗", "知识金字塔: 分类整理"]],
    ]
    
    result = create_mindmap(test_items, "AI学习笔记")
    if result:
        print(f"✅ 思维导图创建成功: {result}")
    else:
        print("❌ 失败")

if __name__ == '__main__':
    test_mindmap()
