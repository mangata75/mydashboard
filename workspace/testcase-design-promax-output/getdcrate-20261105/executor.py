# -*- coding: utf-8 -*-
"""getDcRateListAndDcAroundList 执行器: 经 WinRM 驱动 100.72.220.58 批量执行"""
import winrm, json, os, sys, re

HOST = "100.72.220.58"
USER = r"fn\sichao.huang"
PWD  = os.environ.get("WINRM_PWD", "")
URL  = "http://rtsupplier-out-api.beta1.fn/api/contract/getDcRateListAndDcAroundList"

def run_ps(s, script, timeout=90):
    try:
        r = s.run_ps(script)
        out = r.std_out.decode('gbk', errors='replace').strip()
        err = r.std_err.decode('gbk', errors='replace').strip()
        return r.status_code, out, err
    except Exception as e:
        return -1, "", f"EXC:{e}"

def call(s, body_json=None, raw_body=None, ct="application/json", method="POST"):
    if raw_body is None:
        raw_body = json.dumps(body_json, ensure_ascii=False)
    esc = raw_body.replace("'", "''")
    script = f'''
$ErrorActionPreference = 'Stop'
try {{
    $r = Invoke-WebRequest -Uri '{URL}' -Method {method} -ContentType '{ct}' -Body '{esc}' -TimeoutSec 30 -UseBasicParsing
    $raw = [System.Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
    Write-Output ("HTTP:" + $r.StatusCode)
    Write-Output $raw
}} catch {{
    if ($_.Exception.Response) {{
        $code = [int]$_.Exception.Response.StatusCode
        Write-Output ("HTTP:" + $code)
        try {{
            $sr = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            Write-Output ("BODY:" + $sr.ReadToEnd())
        }} catch {{ Write-Output ("BODY:(read-fail)") }}
    }} else {{
        Write-Output ("ERR:" + $_.Exception.Message)
    }}
}}
'''
    code, out, err = run_ps(s, script)
    http, body = None, None
    for line in out.splitlines():
        if line.startswith("HTTP:"): http = line.split(":",1)[1].strip()
        elif line.startswith("BODY:"): body = line.split(":",1)[1].strip()
        elif line.startswith("ERR:"): pass
        elif http is not None and body is None and line.strip():
            body = line.strip()  # 成功分支：首行非前缀内容即 JSON body
    parsed = None
    if body:
        try: parsed = json.loads(body)
        except Exception: pass
    return http, parsed, body, err

# 用例请求体（编号 -> body），与 cases.json 对应
BODIES = {
    "TC_RATE_QUERY_001": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_002": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":["1001","1002","1003","1004","1005","1006","1007","1008","1009","1010","1016"]},
    "TC_RATE_QUERY_003": {"areaNo":1,"ntSupNo":"2919","dcId":"1999","grpNoList":["100","101","102","103","104","105","106","107","108","110"],"storeNoList":["1001"]},
    "TC_RATE_QUERY_004": {"areaNo":1,"ntSupNo":"2919","dcId":"1999","grpNoList":["100","101","102","103","104","105","106","107","108","110"],"storeNoList":["1001"]},
    "TC_RATE_QUERY_005": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":["1001"]},
    "TC_RATE_QUERY_006": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":["1001","1002","1003"]},
    "TC_RATE_QUERY_007": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":["888888","999999"]},
    "TC_RATE_QUERY_008": {"areaNo":1,"ntSupNo":"000000000","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_009": {"areaNo":1,"ntSupNo":"806561","dcId":"000000","grpNoList":["100"]},
    "TC_RATE_QUERY_010": {"areaNo":1,"ntSupNo":"806561","dcId":"1997","grpNoList":["100"]},
    "TC_RATE_QUERY_011": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["9999"]},
    "TC_RATE_QUERY_012": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100","9999"],"storeNoList":["1001"]},
    "TC_RATE_QUERY_013": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":[]},
    "TC_RATE_QUERY_014": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100","101","102","103","104","105","106","107","108","109","110"]},
    "TC_RATE_QUERY_015": {"ntSupNo":"806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_016": {"areaNo":1,"dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_017": {"areaNo":1,"ntSupNo":"806561","grpNoList":["100"]},
    "TC_RATE_QUERY_018": {"areaNo":1,"ntSupNo":"806561","dcId":"1999"},
    "TC_RATE_QUERY_019": {"areaNo":0,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_020": {"areaNo":-1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_021": {"areaNo":999999999,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_022": {"areaNo":1,"ntSupNo":"806561806561806561806561806561806561806561806561806561806561","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_023": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":[]},
    "TC_RATE_QUERY_024": {"areaNo":1,"ntSupNo":"","dcId":"1999","grpNoList":["100"]},
    "TC_RATE_QUERY_025": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100","100"]},
    "TC_RATE_QUERY_026": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"unknownField":"extra"},
    "TC_RATE_QUERY_027": {"areaNo":1,"ntSupNo":"806561","dcId":"1999","grpNoList":["100"],"storeNoList":["1001"]},
}

# 期望断言：编号 -> (期望 rsCode 或 ANY, 附加检查函数)
EXPECT = {
    "TC_RATE_QUERY_001": ("00000000", lambda p: len(p.get("body", [])) > 0),
    "TC_RATE_QUERY_002": ("00000000", lambda p: len(p.get("body", [])) > 0),
    "TC_RATE_QUERY_003": ("00000000", lambda p: len(p.get("body", [])) > 0),
    "TC_RATE_QUERY_004": ("00000000", None),
    "TC_RATE_QUERY_005": ("00000000", None),
    "TC_RATE_QUERY_006": ("00000000", None),
    "TC_RATE_QUERY_007": ("00000000", lambda p: len(p.get("body", [])) == 0),
    "TC_RATE_QUERY_008": ("999999999", None),
    "TC_RATE_QUERY_009": ("999999999", None),
    "TC_RATE_QUERY_010": ("020", None),
    "TC_RATE_QUERY_011": ("00000000", lambda p: len(p.get("body", [])) == 0),
    "TC_RATE_QUERY_012": ("00000000", None),
    "TC_RATE_QUERY_013": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_014": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_015": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_016": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_017": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_018": ("rtsupplier-out-api-990399", None),
    "TC_RATE_QUERY_019": ("ANY", None),
    "TC_RATE_QUERY_020": ("ANY", None),
    "TC_RATE_QUERY_021": ("ANY", None),
    "TC_RATE_QUERY_022": ("ANY", None),
    "TC_RATE_QUERY_023": ("00000000", None),
    "TC_RATE_QUERY_024": ("ANY", None),
    "TC_RATE_QUERY_025": ("ANY", None),
    "TC_RATE_QUERY_026": ("00000000", None),
    "TC_RATE_QUERY_027": ("00000000", None),
}

def main():
    if not PWD:
        print("错误: 未设置环境变量 WINRM_PWD"); sys.exit(1)
    s = winrm.Session(f"http://{HOST}:5985/wsman", auth=(USER, PWD),
                      transport='ntlm', server_cert_validation='ignore')
    # 冒烟: 先连通
    code, out, err = run_ps(s, "Write-Output ('SMOKE:' + $env:COMPUTERNAME)")
    if "SMOKE:" not in out:
        print(f"WinRM 连通失败: code={code} out={out} err={err}"); sys.exit(2)
    print(f"WinRM 连通 OK: {out.strip()}")

    results = []
    for cid, body in BODIES.items():
        http, parsed, raw, err = call(s, body_json=body)
        exp_code, extra = EXPECT[cid]
        rs = (parsed or {}).get("rsCode", "(no-rsCode)")
        ok = (exp_code == "ANY") or (rs == exp_code)
        if ok and extra and parsed is not None:
            try: ok = extra(parsed)
            except Exception: ok = False
        n_body = len((parsed or {}).get("body") or []) if parsed else 0
        results.append((cid, http, rs, n_body, "PASS" if ok else "FAIL", json.dumps(body, ensure_ascii=False)))
        print(f"{cid} | HTTP {http} | rsCode={rs} | body={n_body} | {'PASS' if ok else 'FAIL'}")

    # 汇总
    passed = sum(1 for r in results if r[4] == "PASS")
    print(f"\n=== 汇总: {passed}/{len(results)} PASS ===")
    for r in results:
        if r[4] == "FAIL":
            print(f"  FAIL {r[0]}: 期望 rsCode={EXPECT[r[0]][0]}, 实际={r[2]} (body={r[1]})")

if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    main()
