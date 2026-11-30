#!/usr/bin/env bash
# 回滚：从 Podman 栈切回 Docker 栈（迁移失败时的兜底）。
#
# 触发条件（任一即回滚）：
#   * 门户 /api/health 非 200；
#   * 生信 /api/v1/health 非 ok；
#   * AgentScope /healthz 不通；
#   * 任一关键容器未运行。
set -euo pipefail

say() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }

say '=== 停止 Podman 栈 ==='
su -s /bin/bash labstack -c \
  'cd /opt/labstack/compose && podman-compose --env-file labstack.env -f labstack.yaml down' 2>&1 | tail -5 || true

say '=== 恢复 Docker 栈 ==='
for d in /opt/labstack/services/core /opt/labstack/services/search \
         /opt/labstack/services/snapotter /opt/labstack/services/research-api \
         /opt/labstack/services/docparse /opt/labspace/deploy; do
  [ -f "$d/compose.yaml" ] || continue
  say "--- $d"
  ( cd "$d" && docker compose up -d --remove-orphans 2>&1 | tail -3 ) || say "  启动失败：$d"
done

say '=== 等待健康 ==='
for _ in $(seq 1 40); do
  be=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:8088/api/health 2>/dev/null || echo 000)
  bio=$(curl -s --max-time 4 http://127.0.0.1:8100/api/v1/health 2>/dev/null | grep -c '"status":"ok"' || true)
  if [ "$be" = 200 ] && [ "$bio" = 1 ]; then
    say "已恢复：门户 200、生信 ok"
    exit 0
  fi
  sleep 3
done
say "回滚后仍未健康：门户=$be 生信=$bio（请手工检查）"
exit 1
