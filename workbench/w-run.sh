#!/bin/bash
# Launch workbench via systemd-run transient scope so it survives the ssh session.
set -e
APP=/root/apps/workbench
export PATH=/root/.nvm/versions/node/v22.22.2/bin:$PATH

# stop any previous transient unit
systemctl stop workbench-bridge-app 2>/dev/null || true

systemd-run --unit=workbench-bridge-app \
  --setenv=PATH=/root/.nvm/versions/node/v22.22.2/bin:/usr/local/bin:/usr/bin:/bin \
  --setenv=HOME=/root \
  --setenv=WORKBENCH_DB_PATH=$APP/data/workbench.db \
  --setenv=PORT=3210 \
  --setenv=HOST=0.0.0.0 \
  --working-directory=$APP \
  /root/.nvm/versions/node/v22.22.2/bin/node server.js

sleep 3
echo "=== unit status ==="
systemctl status workbench-bridge-app --no-pager 2>&1 | head -8
echo "=== connect check ==="
curl -s http://127.0.0.1:3210/api/health && echo " <- HEALTH OK" || echo "health FAILED"
