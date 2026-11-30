#!/usr/bin/env bash
# 从 Docker 切换到 Podman（rootless，专用账号 labstack）。
#
# 流程刻意做成「先起 Podman、验证、再停 Docker」：
#   1. Podman 栈用**不同容器名**（lab-portal / lab-search / lab-research…）起在
#      **不同端口**（127.0.0.1:18088 等），与 Docker 栈并存，互不干扰；
#   2. 验证通过后，改 Nginx 上游指向新端口，再停 Docker 栈；
#   3. 回滚只需把 Nginx 上游改回旧端口并重启 Docker 栈。
#
# 用法：
#   ops/podman-migrate.sh verify   # 校验 Podman 栈健康
#   ops/podman-migrate.sh cutover  # Nginx 切到 Podman 并停 Docker
#   ops/podman-migrate.sh rollback # 切回 Docker
set -euo pipefail

NGINX_SITE=/etc/nginx/sites-enabled/labspace.conf
NGINX_BACKUP=/etc/nginx/sites-enabled/labspace.conf.docker-backup
COMPOSE_DIR=/opt/labstack/compose

stack() {
  su -s /bin/bash "$STACK_USER" -c \
    "cd '$COMPOSE_DIR' && podman-compose --env-file '$COMPOSE_DIR/labstack.env' -f labstack.yaml $*"
}

case "${1:-verify}" in
  verify)
    echo "=== Podman 栈状态 ==="
    stack "ps"
    echo
    echo "=== 健康端点 ==="
    for probe in \
      "127.0.0.1:18088/api/health 门户后端" \
      "127.0.0.1:18099/healthz SSH 网关" \
      "127.0.0.1:18103/healthz AgentScope" \
      "127.0.0.1:18116/actuator/health Stirling" \
      "127.0.0.1:18117/health Mailbox" ; do
      set -- $probe
      code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 "http://$1$2" 2>/dev/null || echo 000)
      printf '  %-12s %s\n' "$3" "$code"
    done
    ;;
  cutover)
    echo "=== 备份 Nginx 配置 ==="
    cp -a "$NGINX_SITE" "$NGINX_BACKUP"
    echo "=== Nginx 上游切到 Podman 端口 ==="
    sed -i \
      -e 's#127\.0\.0\.1:8088#127.0.0.1:18088#g' \
      -e 's#127\.0\.0\.1:8118#127.0.0.1:18099#g' \
      -e 's#127\.0\.0\.1:8103#127.0.0.1:18103#g' \
      -e 's#127\.0\.0\.1:8116#127.0.0.1:18116#g' \
      -e 's#127\.0\.0\.1:8117#127.0.0.1:18117#g' \
      "$NGINX_SITE"
    nginx -t
    systemctl reload nginx
    echo "=== 停止 Docker 栈（数据保留在 /srv/labdata）==="
    cd /opt/labspace/deploy && docker compose down --remove-orphans || true
    cd /opt/labstack/services/core && docker compose down --remove-orphans || true
    cd /opt/labstack/services/search && docker compose down --remove-orphans || true
    cd /opt/labstack/services/snapotter && docker compose down --remove-orphans || true
    cd /opt/labstack/services/research-api && docker compose down --remove-orphans || true
    cd /opt/labstack/services/docparse && docker compose down --remove-orphans || true
    echo "完成。回滚：$0 rollback"
    ;;
  rollback)
    echo "=== Nginx 上游切回 Docker ==="
    [ -f "$NGINX_BACKUP" ] && cp -a "$NGINX_BACKUP" "$NGINX_SITE"
    nginx -t && systemctl reload nginx
    cd /opt/labspace/deploy && docker compose up -d || true
    cd /opt/labstack/services/core && docker compose up -d || true
    cd /opt/labstack/services/search && docker compose up -d || true
    cd /opt/labstack/services/snapotter && docker compose up -d || true
    cd /opt/labstack/services/research-api && docker compose up -d || true
    cd /opt/labstack/services/docparse && docker compose up -d || true
    echo "已切回 Docker"
    ;;
  *)
    echo "用法: $0 {verify|cutover|rollback}" >&2
    exit 2
    ;;
esac
