#!/usr/bin/env bash
# LabStack 栈管理：Podman + podman-compose。
#
# 为什么用 rootful Podman 而不是 rootless：
#   实验室文件树 /srv/lab 的权限模型按**宿主机 uid**（1000 等）授权；
#   rootless 会把容器内 uid 映射到 subuid（300000+），既有 ACL 全部失效。
#   rootful Podman 保持 uid 语义不变，容器内进程仍以非 root 用户运行（编排里 user:）。
#   专用账号 labstack 拥有编排文件与运维脚本；日常执行经 sudo 调用本脚本。
#
# 常用：
#   ops/labstack.sh up            启动全部服务
#   ops/labstack.sh down          停止全部服务
#   ops/labstack.sh ps            查看状态
#   ops/labstack.sh logs backend  查看日志
#   ops/labstack.sh pull <image>  从本地 Docker 库离线导入镜像
set -euo pipefail

COMPOSE_DIR=/opt/labstack/compose
COMPOSE_FILE="$COMPOSE_DIR/labstack.yaml"
ENV_FILE="$COMPOSE_DIR/labstack.env"

as_stack() {
  cd "$COMPOSE_DIR"
  podman-compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"
}

case "${1:-ps}" in
  up)      as_stack up -d --remove-orphans ;;
  down)    as_stack down ;;
  restart) shift || true; as_stack restart "$@" ;;
  ps)      as_stack ps ;;
  logs)    shift || true; as_stack logs --tail=100 "$@" ;;
  config)  as_stack config ;;
  # Docker Hub 在本机不通：第三方镜像从本地 Docker 库导出后导入 Podman。
  pull)
    shift || true
    for image in "$@"; do
      echo "导出 $image"
      docker save "$image" | podman load
    done
    ;;
  *)
    echo "用法: $0 {up|down|restart|ps|logs|config|pull <image...>}" >&2
    exit 2
    ;;
esac
