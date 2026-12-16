#!/usr/bin/env python3
"""
Obsidian WebDAV CLI - 通过 WebDAV 管理 Obsidian 笔记
适配坚果云 WebDAV
"""

import os
import sys
import json
import argparse
import re
from datetime import datetime
from typing import Dict, List, Optional
import requests
from requests.auth import HTTPBasicAuth
import urllib.parse

# WebDAV 配置
WEBDAV_URL = os.environ.get('OBSIDIAN_WEBDAV_URL', 'https://dav.jianguoyun.com/dav/')
WEBDAV_USER = os.environ.get('OBSIDIAN_WEBDAV_USER', '690132010@qq.com')
WEBDAV_PASS = os.environ.get('OBSIDIAN_WEBDAV_PASS', '')
VAULT_NAME = os.environ.get('OBSIDIAN_VAULT', 'MyNotes')

def get_auth():
    return HTTPBasicAuth(WEBDAV_USER, WEBDAV_PASS)

def get_full_path(remote_path: str) -> str:
    """获取 WebDAV 完整路径"""
    base = WEBDAV_URL.rstrip('/')
    vault = VAULT_NAME
    path = remote_path.lstrip('/')
    return f"{base}/{vault}/{path}"

def webdav_propfind(path: str = "", depth: str = "1") -> List[Dict]:
    """获取目录列表"""
    url = get_full_path(path) if path else WEBDAV_URL.rstrip('/') + "/" + VAULT_NAME + "/"
    try:
        resp = requests.request('PROPFIND', url, auth=get_auth(), headers={'Depth': depth}, timeout=30)
        if resp.status_code != 207:
            return []
        
        import xml.etree.ElementTree as ET
        ns = {'d': 'DAV:'}
        root = ET.fromstring(resp.text.encode('utf-8'))
        results = []
        
        for response in root.findall('.//d:response', ns):
            href = response.find('d:href', ns)
            if href is not None:
                results.append({
                    'href': urllib.parse.unquote(href.text),
                    'name': urllib.parse.unquote(href.text).split('/')[-1] if href.text.endswith('/') else urllib.parse.unquote(href.text).split('/')[-1]
                })
        return results
    except Exception as e:
        print(f"Error: {e}", file=sys.stderr)
        return []

def webdav_get(path: str) -> Optional[str]:
    """读取文件内容"""
    url = get_full_path(path)
    try:
        resp = requests.get(url, auth=get_auth(), timeout=30)
        if resp.status_code == 200:
            return resp.text
        return None
    except Exception as e:
        print(f"Error reading {path}: {e}", file=sys.stderr)
        return None

def webdav_put(path: str, content: str) -> bool:
    """写入文件"""
    url = get_full_path(path)
    try:
        resp = requests.put(url, auth=get_auth(), data=content.encode('utf-8'), timeout=30)
        return resp.status_code in [200, 201, 204]
    except Exception as e:
        print(f"Error writing {path}: {e}", file=sys.stderr)
        return False

def webdav_mkdir(path: str) -> bool:
    """创建目录"""
    url = get_full_path(path)
    try:
        resp = requests.request('MKCOL', url, auth=get_auth(), timeout=30)
        return resp.status_code in [200, 201, 204]
    except Exception as e:
        print(f"Error creating dir {path}: {e}", file=sys.stderr)
        return False

def list_notes(folder: str = "") -> List[Dict]:
    """列出笔记"""
    items = webdav_propfind(folder)
    notes = []
    for item in items:
        name = item['name']
        if name.endswith('.md'):
            notes.append({
                'name': name[:-3],
                'path': item['href'],
                'title': name[:-3]
            })
    return notes

def list_folders() -> List[str]:
    """列出文件夹"""
    items = webdav_propfind("", depth="1")
    folders = []
    for item in items:
        href = item['href']
        if href.endswith('/'):
            name = href.rstrip('/').split('/')[-1]
            if name and name != VAULT_NAME:
                folders.append(name)
    return folders

def read_note(name: str) -> Optional[Dict]:
    """读取笔记内容"""
    # 先搜索找到完整路径
    all_notes = list_notes()
    for note in all_notes:
        if note['name'].lower() == name.lower() or note['title'].lower() == name.lower():
            content = webdav_get(note['name'] + '.md')
            if content:
                return {
                    'name': note['name'],
                    'title': note['title'],
                    'content': content
                }
    return None

def create_note(title: str, content: str, folder: str = "", tags: List[str] = None) -> bool:
    """创建新笔记"""
    # 确保文件夹存在
    if folder:
        webdav_mkdir(folder)
        path = f"{folder}/{title}.md"
    else:
        path = f"{title}.md"
    
    # 添加 frontmatter
    frontmatter = f"""---
date: {datetime.now().strftime('%Y-%m-%d')}
"""
    if tags:
        frontmatter += f"tags: {json.dumps(tags)}\n"
    frontmatter += "---\n\n"
    
    full_content = frontmatter + content
    return webdav_put(path, full_content)

def edit_note(name: str, action: str, content: str) -> bool:
    """编辑笔记"""
    note = read_note(name)
    if not note:
        print(f"Note not found: {name}", file=sys.stderr)
        return False
    
    # 找到文件路径
    all_notes = list_notes()
    file_path = None
    for n in all_notes:
        if n['name'].lower() == name.lower():
            file_path = n['name'] + '.md'
            break
    
    if not file_path:
        return False
    
    current = note['content']
    
    if action == 'append':
        new_content = current + '\n\n' + content
    elif action == 'prepend':
        new_content = content + '\n\n' + current
    elif action == 'replace':
        new_content = content
    else:
        print(f"Unknown action: {action}", file=sys.stderr)
        return False
    
    return webdav_put(file_path, new_content)

def search_notes(query: str) -> List[Dict]:
    """搜索笔记"""
    notes = list_notes()
    results = []
    query_lower = query.lower()
    
    for note in notes:
        content = webdav_get(note['name'] + '.md')
        if content and query_lower in content.lower():
            # 找到匹配位置
            idx = content.lower().find(query_lower)
            context = content[max(0, idx-50):min(len(content), idx+50)]
            results.append({
                'name': note['name'],
                'title': note['title'],
                'context': context.replace('\n', ' ')
            })
    
    return results

def main():
    parser = argparse.ArgumentParser(description='Obsidian WebDAV CLI')
    parser.add_argument('command', choices=['list', 'folders', 'read', 'create', 'edit', 'search'])
    parser.add_argument('args', nargs='*', help='Command arguments')
    parser.add_argument('--folder', '-f', help='Folder for create command')
    parser.add_argument('--content', '-c', help='Content for create/edit')
    parser.add_argument('--tags', '-t', nargs='+', help='Tags for create command')
    parser.add_argument('--action', '-a', choices=['append', 'prepend', 'replace'], help='Edit action')
    parser.add_argument('--json', action='store_true', help='Output as JSON')
    
    args = parser.parse_args()
    
    # 从配置文件读取密码
    config_path = os.path.expanduser('~/.config/obsidian/config.json')
    if os.path.exists(config_path):
        with open(config_path) as f:
            config = json.load(f)
            global WEBDAV_URL, WEBDAV_USER, WEBDAV_PASS, VAULT_NAME
            WEBDAV_URL = config.get('webdav_url', WEBDAV_URL)
            WEBDAV_USER = config.get('username', WEBDAV_USER)
            WEBDAV_PASS = config.get('password', WEBDAV_PASS)
            VAULT_NAME = config.get('vault_name', VAULT_NAME)
    
    if args.command == 'list':
        folder = args.args[0] if args.args else ""
        notes = list_notes(folder)
        if args.json:
            print(json.dumps(notes, ensure_ascii=False))
        else:
            for note in notes:
                print(f"- {note['title']}")
    
    elif args.command == 'folders':
        folders = list_folders()
        if args.json:
            print(json.dumps(folders, ensure_ascii=False))
        else:
            for f in folders:
                print(f"- {f}/")
    
    elif args.command == 'read':
        if not args.args:
            print("Usage: read <note-name>", file=sys.stderr)
            sys.exit(1)
        note = read_note(args.args[0])
        if note:
            if args.json:
                print(json.dumps(note, ensure_ascii=False))
            else:
                print(note['content'])
        else:
            print(f"Note not found: {args.args[0]}", file=sys.stderr)
            sys.exit(1)
    
    elif args.command == 'create':
        if not args.args:
            print("Usage: create <title> --content '...' [--folder F] [--tags t1 t2]", file=sys.stderr)
            sys.exit(1)
        title = args.args[0]
        if not args.content:
            print("--content is required", file=sys.stderr)
            sys.exit(1)
        success = create_note(title, args.content, args.folder or "", args.tags)
        if success:
            print(f"Created: {title}")
        else:
            print("Failed to create note", file=sys.stderr)
            sys.exit(1)
    
    elif args.command == 'edit':
        if len(args.args) < 1 or not args.action or not args.content:
            print("Usage: edit <note-name> --action <append|prepend|replace> --content '...'", file=sys.stderr)
            sys.exit(1)
        success = edit_note(args.args[0], args.action, args.content)
        if success:
            print(f"Edited: {args.args[0]}")
        else:
            print("Failed to edit note", file=sys.stderr)
            sys.exit(1)
    
    elif args.command == 'search':
        if not args.args:
            print("Usage: search <query>", file=sys.stderr)
            sys.exit(1)
        results = search_notes(args.args[0])
        if args.json:
            print(json.dumps(results, ensure_ascii=False))
        else:
            for r in results:
                print(f"- {r['title']}")
                print(f"  {r['context'][:100]}...")

if __name__ == '__main__':
    main()
