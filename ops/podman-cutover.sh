#!/usr/bin/env bash
# Docker → Podman 最终切换（rootful Podman，uid 语义与现有 ACL 保持一致）。
#
# 前提：
#   1. 镜像已全部导入 root Podman（`podman images` 能看到本栈全部镜像）；
#   2. 已用 ops/backup.sh 做过一次数据库备份；
#   3. 已确认回滚脚本可用（ops/rollback-to-docker.sh）。
#
# 切换窗口尽量短：停 Docker → 起 Podman → 健康检查。
# 任一步失败立即执行 rollback-to-docker.sh。
set -euo pipefail

say() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }

check_images() {
  local missing=()
  for img in \
    localhost/lab/labspace-backend:1.0.0 \
    localhost/lab/labspace-biotools:1.0.0 \
    localhost/lab/labspace-latex:1.0.0 \
    localhost/lab/agentscope-service:2.0.12 \
    localhost/lab/research-api:1.0.0 \
    pgvector/pgvector:pg17 baserow/baserow:2.4.1 apache/tika:3.2.3.0-full \
    searxng/searxng:latest valkey/valkey:8-alpine snapotter/snapotter:latest \
    postgres:17-alpine redis:8-alpine qdrant/qdrant:latest \
    jgraph/drawio:latest stirlingtools/stirling-pdf:latest \
    awwaawwa/pdfmathtranslate-next:latest ghcr.io/benethos-hub/benethos-mailbox-service:0.7.5; do
    podman image exists "$img" 2>/dev/null || missing+=("$img")
  done
  if [ ${#missing[@]} -gt 0 ]; then
    say "缺少镜像："
    printf '  %s\n' "${missing[@]}"
    exit 1
  fi
  say "镜像齐全"
}

case "${1:-check}" in
  check)
    check_images
    ;;
  cutover)
    check_images
    say '=== 停 Docker 栈 ==='
    for d in /opt/labspace/deploy /opt/labstack/services/core /opt/labstack/services/search \
             /opt/labstack/services/snapotter /opt/labstack/services/research-api \
             /opt/labstack/services/docparse; do
      [ -f "$d/compose.yaml" ] || continue
      ( cd "$d" && docker compose down --remove-orphans --timeout 20 2>&1 | tail -2 ) || true
    done
    say '=== 启动 Podman 栈 ==='
    cd /opt/labstack/compose
    podman-compose --env-file labstack.env -f labstack.yaml up -d --remove-orphans 2>&1 | tail -10
    say '=== 健康检查 ==='
    ok=0
    for _ in $(seq 1 40); do
      be=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:8088/api/health 2>/dev/null || echo 000)
      ss=$(curl -s -o /dev/null -w '%{http_code}' --max-time 4 http://127.0.0.1:8118/healthz 2>/dev/null || echo 000)
      if [ "$be" = 200 ] && [ "$ss" = 200 ]; then ok=1; break; fi
      sleep 4
    done
    if [ "$ok" = 1 ]; then
      say "切换成功：门户 200、SSH 网关 200"
    else
      say "切换失败：门户=$be SSH=$ss，执行回滚"
      /opt/labspace/ops/rollback-to-docker.sh || true
      exit 1
    fi
    ;;
  *)
    echo "用法: $0 {check|cutover}" >&2
    exit 2
    ;;
esac
