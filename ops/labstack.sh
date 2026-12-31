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

# podman-compose 不实现 depends_on 的健康等待：postgres 在 crash recovery 期间
# 会拒绝连接（CannotConnectNowError），后端容器若此时启动会直接退出。
# 因此 up 之后必须等 postgres 真正 accept connections，再补起依赖它的服务。
wait_for_postgres() {
  local svc="$1" user="$2" tries="${3:-40}"
  for _ in $(seq 1 "$tries"); do
    podman exec "$svc" pg_isready -U "$user" >/dev/null 2>&1 && return 0
    sleep 3
  done
  return 1
}

# LabGo 启动时要拉取 SnapOtter OpenAPI 工具目录建立统一语料；容器刚重建时
# 端口还未就绪会导致工具目录为空（PDF 合并等搜不到）。等端口健康后再交给
# labgo / 上层重启，避免每次重建后都要手工重启 Go 核心。
wait_for_snapotter() {
  local tries="${1:-30}"
  for _ in $(seq 1 "$tries"); do
    if curl -fsS --max-time 3 http://127.0.0.1:8092/health >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

as_stack() {
  cd "$COMPOSE_DIR"
  # 必须 --in-pod=false：podman-compose 1.3.0 默认把服务放进同一个 pod，
  # 同 pod 容器共享网络命名空间会导致容器名解析与端口映射互相冲突（实测断网）。
  podman-compose --in-pod=false --env-file "$ENV_FILE" -f "$COMPOSE_FILE" "$@"

  case "$1" in
    up)
      # 等两个 Postgres 实例就绪，再重建依赖它们的应用容器
      wait_for_postgres lab-postgres labspace || true
      wait_for_postgres lab-snapotter-postgres postgres || true
      wait_for_snapotter 30 || true
      for svc in lab-portal lab-agentscope lab-snapotter; do
        if [[ "$(podman inspect -f '{{.State.Status}}' "$svc" 2>/dev/null)" != "running" ]]; then
          podman start "$svc" >/dev/null 2>&1 || true
        fi
      done
      ;;
  esac
}

# 构建镜像必须走 host 网络：buildah 的构建容器默认走 Podman 网桥，
# 而 nftables 的 forward 策略只放行了已知网段，构建容器解析不了
# pypi.org，pip 会以 "Temporary failure in name resolution" 失败。
build_image() {
  local service="$1"
  local spec context dockerfile target
  spec=$(python3 /opt/labspace/ops/_build_spec.py "$COMPOSE_FILE" "$service")
  context=$(printf '%s\n' "$spec" | sed -n 1p)
  dockerfile=$(printf '%s\n' "$spec" | sed -n 2p)
  target=$(printf '%s\n' "$spec" | sed -n 3p)
  if [[ -z "$context" ]]; then
    echo "服务 $service 没有 build 段" >&2
    return 2
  fi
  echo "构建 $service（host 网络）：context=$context target=${target:-默认}"
  podman build --network=host \
    -f "$context/$dockerfile" \
    ${target:+--target "$target"} \
    -t "localhost/lab/labspace-backend:1.0.0" \
    "$context"
}

case "${1:-ps}" in
  up)      as_stack up -d --remove-orphans ;;
  down)    as_stack down ;;
  restart) shift || true; as_stack restart "$@" ;;
  ps)      as_stack ps ;;
  logs)    shift || true; as_stack logs --tail=100 "$@" ;;
  config)  as_stack config ;;
  # Docker Hub 在本机不通：第三方镜像从本地 Docker 库导出后导入 Podman。
  build)
    shift || true
    for svc in "$@"; do
      build_image "$svc"
    done
    ;;
  pull)
    shift || true
    for image in "$@"; do
      echo "导出 $image"
      docker save "$image" | podman load
    done
    ;;
  *)
    echo "用法: $0 {up|down|restart|ps|logs|config|build <service...>|pull <image...>}" >&2
    exit 2
    ;;
esac
