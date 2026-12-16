#!/usr/bin/env python3
"""
把 dsh 的模型配置派生自 OpenClaw 主程序（唯一配置源）。

来源（只读）: /root/.openclaw/openclaw.json
  - agents.defaults.model.primary      例: arkcode/deepseek-v4.1-flash
  - agents.defaults.model.fallbacks    例: ["deepseek/deepseek-flash"]
  - models.providers.<provider>.{baseUrl, apiKey, api, models}

输出:
  - /root/.dsh/.credentials.yaml                 (refs.<PROVIDER>_API_KEY = apiKey，records 段原样保留)
  - /root/.dsh/profiles/web/cordis.patch.yml     (llm-pi-ai providers + agent-default-model)

用法:
  sync-model.py                      # dsh 默认 = primary（幂等，默认行为）
  sync-model.py --target deepseek/deepseek-flash
                                     # dsh 默认 = 指定路由；primary + 所有 fallbacks 的 provider 都会注册

dsh 的 agent-default-model 只有一个槽位（无 fallback 列表），
所以「用兜底模型」= 把 --target 指到 fallback 路由上。

不写第二套凭据：apiKey 只从 openclaw.json 派生写入 dsh 的 credentials refs，
脚本里不出现任何字面量 key。
退出码: 0=成功(可能无变化)  2=配置源不可用/模型不在端点列表
"""
import argparse
import json
import os
import re
import sys

OPENCLAW = "/root/.openclaw/openclaw.json"
CREDS = "/root/.dsh/.credentials.yaml"
PATCH = "/root/.dsh/profiles/web/cordis.patch.yml"

BASE_PATCH_HEADER = """# Your patch layer for this dsh profile, applied after every bundle layer:
# a top-level YAML array of loader patch entries (id-targeted config
# overrides, disables, and insert lists; `!!js` expressions allowed).
#
# 注意：本文件中 `# >>> model-sync` 到 `# <<< model-sync` 之间的内容由
# /root/apps/dsh-web/sync-model.py 自动生成（来源 openclaw.json），手改会被覆盖。
"""


def ref_name(provider):
    """provider 名 -> credentials ref 名，例 arkcode -> ARKCODE_API_KEY"""
    return re.sub(r"[^A-Za-z0-9]", "_", provider).upper() + "_API_KEY"


def resolve_model(prov, model_id):
    """校验 model_id 在端点模型列表里；不在则取同族候选并告警。"""
    raw = prov.get("models") or {}
    if isinstance(raw, dict):
        ids = list(raw.keys())
    elif isinstance(raw, list):
        ids = [m.get("id") if isinstance(m, dict) else m for m in raw]
    else:
        ids = []

    if not ids or model_id in ids:
        return model_id

    family = re.match(r"^(.*?)[.-]?\d*$", model_id)
    stem = family.group(1) if family else model_id
    cands = [i for i in ids if i and i.startswith(stem)] or [
        i for i in ids if i and model_id.split(".")[0] in i
    ]
    if not cands:
        raise SystemExit(
            f"sync-model: 模型 {model_id!r} 不在端点列表，且找不到同族候选。可用: {ids[:12]}"
        )
    print(
        f"sync-model: 警告 {model_id!r} 不在端点列表，改用同族 {cands[0]!r}",
        file=sys.stderr,
    )
    return cands[0]


def load_source(target=None):
    """返回 (target_provider, target_model, providers_order, providers_map)"""
    with open(OPENCLAW, "r", encoding="utf-8") as f:
        d = json.load(f)
    defaults = d.get("agents", {}).get("defaults", {})
    model_cfg = defaults.get("model")
    if isinstance(model_cfg, str):
        primary, fallbacks = model_cfg, []
    elif isinstance(model_cfg, dict):
        primary = model_cfg.get("primary")
        fallbacks = list(model_cfg.get("fallbacks") or [])
    else:
        raise SystemExit(f"sync-model: agents.defaults.model 不可用: {model_cfg!r}")

    if not primary or "/" not in primary:
        raise SystemExit(f"sync-model: agents.defaults.model.primary 不可用: {primary!r}")

    target = target or primary
    if "/" not in target:
        raise SystemExit(f"sync-model: --target 需要 provider/model 形式: {target!r}")

    # 注册顺序：primary → fallbacks → target（去重，保持稳定以维持幂等）
    order, seen = [], set()
    for route in [primary] + fallbacks + [target]:
        if route and route not in seen:
            seen.add(route)
            order.append(route)

    provs, prov_order = {}, []
    resolved = {}
    for route in order:
        name, model_id = route.split("/", 1)
        p = d.get("models", {}).get("providers", {}).get(name)
        if not p:
            raise SystemExit(f"sync-model: provider {name!r} 不在 openclaw.json 里")
        base_url, api_key = p.get("baseUrl"), p.get("apiKey")
        if not base_url or not api_key:
            raise SystemExit(f"sync-model: provider {name!r} 缺 baseUrl/apiKey")
        mid = resolve_model(p, model_id)
        resolved[route] = mid
        if name not in provs:
            provs[name] = {
                "baseUrl": base_url,
                "apiKey": api_key,
                "api": p.get("api") or "openai-completions",
                "models": [],
                "ref": ref_name(name),
            }
            prov_order.append(name)
        if mid not in provs[name]["models"]:
            provs[name]["models"].append(mid)

    t_provider, _ = target.split("/", 1)
    return t_provider, resolved[target], prov_order, provs


def write_credentials(refs):
    """只替换 refs 段，文件的其它段（如 records）逐字保留。"""
    old = open(CREDS, encoding="utf-8").read() if os.path.exists(CREDS) else "version: 1\n"

    m = re.search(r"^refs:\n((?:[ \t]+[^\n]*\n)*)", old, re.M)
    existing = {}
    if m:
        for line in m.group(1).splitlines():
            mm = re.match(r"^  ([A-Za-z_][A-Za-z0-9_]*): (.+)$", line)
            if mm:
                existing[mm.group(1)] = mm.group(2)
    existing.update(refs)

    block = "refs:\n" + "".join(f"  {k}: {v}\n" for k, v in existing.items())
    if m:
        text = old[: m.start()] + block + old[m.end() :]
    elif old.startswith("version:"):
        first_nl = old.index("\n") + 1
        text = old[:first_nl] + block + old[first_nl:]
    else:
        text = block + old

    if text != old:
        os.makedirs(os.path.dirname(CREDS), exist_ok=True)
        with open(CREDS, "w", encoding="utf-8") as f:
            f.write(text)
        os.chmod(CREDS, 0o600)
        return True
    return False


def build_block(t_provider, t_model, prov_order, provs):
    lines = ["# >>> model-sync (源: openclaw.json#agents.defaults.model)"]
    lines.append("- id: llm-pi-ai")
    lines.append("  name: '@deepseek-ai/dsh-llm-pi-ai'")
    lines.append("  config:")
    lines.append("    providers:")
    for name in prov_order:
        p = provs[name]
        lines.append(f"      {name}:")
        lines.append(f"        apiKeyEnv: {p['ref']}")
        lines.append(f"        displayName: {name}")
        lines.append(f"        api: {p['api']}")
        lines.append(f"        baseURL: {p['baseUrl']}")
        lines.append("        models:")
        for mid in p["models"]:
            lines.append(f"          - id: {mid}")
            lines.append(f"            name: {mid}")
    lines.append("- id: agent-default-model")
    lines.append("  name: '@deepseek-ai/dsh-agent-default-model'")
    lines.append("  config:")
    lines.append(f"    provider: {t_provider}")
    lines.append(f"    model: {t_model}")
    lines.append("# <<< model-sync")
    return "\n".join(lines) + "\n"


def write_patch(block):
    old = open(PATCH, encoding="utf-8").read() if os.path.exists(PATCH) else BASE_PATCH_HEADER
    body = old
    if "# >>> model-sync" in body:
        body = re.sub(r"# >>> model-sync.*?# <<< model-sync\n?", "", body, flags=re.S)
    # 规范化尾部空行，保证同样的源配置生成的文本逐字节一致（幂等）
    body = body.rstrip("\n")
    text = body + "\n\n" + block
    if text != old:
        with open(PATCH, "w", encoding="utf-8") as f:
            f.write(text)
        return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument(
        "--target",
        default=None,
        help="dsh 默认模型路由 provider/model（默认取 openclaw 的 primary）",
    )
    args = ap.parse_args()

    t_provider, t_model, prov_order, provs = load_source(args.target)
    creds = {provs[n]["ref"]: provs[n]["apiKey"] for n in prov_order}
    c = write_credentials(creds)
    p = write_patch(build_block(t_provider, t_model, prov_order, provs))
    changed = c or p
    print(
        f"sync-model: target={t_provider}/{t_model} "
        f"providers={','.join(prov_order)} "
        f"credential={'updated' if c else 'same'} patch={'updated' if p else 'same'} "
        f"=> {'CHANGED' if changed else 'UNCHANGED'}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
