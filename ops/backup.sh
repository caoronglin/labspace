#!/usr/bin/env bash
# LabSpace 加密增量备份（restic + zstd 压缩 + AES-256 加密 + 去重）
#
# 备份内容：
#   * PostgreSQL 逻辑备份（labspace / casdoor / cropgenome / snapotter）
#   * 教学与用户数据（/srv/lab、/srv/labdata/bioinfo-training）
#   * 项目源码与部署配置（/opt/labspace 等，排除依赖与缓存）
#   * 系统认证配置（/etc/labspace，0600 权限）
#
# 恢复演练见 docs/BACKUP.md。口令文件默认 /etc/labspace/backup.key（0600），
# 丢失口令将无法恢复，请离线保存一份。
set -euo pipefail

REPO="${LAB_BACKUP_REPO:-/srv/labbackup/restic}"
PASS_FILE="${LAB_BACKUP_PASS_FILE:-/etc/labspace/backup.key}"
STAGE_ROOT="${LAB_BACKUP_STAGE:-/srv/labbackup}"
STATUS_FILE="${LAB_BACKUP_STATUS_FILE:-/srv/labdata/labgo/backup-status.json}"
LOG_TAG="lab-backup"
# 备份默认只保留 3 天；后台展示同一条保留策略。
# 保留策略的对外展示值（写进状态文件给管理端看）；
# 实际策略按 scope 分开设定，见下方 RETENTION。
KEEP_WITHIN="${LAB_BACKUP_KEEP_WITHIN:-3d}"
SCOPE="${1:-${LAB_BACKUP_SCOPE:-full}}"

umask 077
log() { printf '[%s] %s\n' "$(date '+%F %T')" "$*"; }
die() { log "ERROR: $*"; exit 1; }

# 同一宿主机的备份、保留策略与手动删除共享一把锁。
# 未取得锁时不能覆盖另一任务的状态文件。
command -v restic >/dev/null || die "restic 未安装"
case "$SCOPE" in
  full|core) ;;
  *) die "未知备份范围：$SCOPE（可用：full / core）" ;;
esac
export RESTIC_PASSWORD_FILE="$PASS_FILE"
export RESTIC_REPOSITORY="$REPO"
export XDG_CACHE_HOME="${LAB_BACKUP_CACHE:-/var/cache/lab-backup}"
LOCK_FILE="${LAB_BACKUP_LOCK:-/run/lock/lab-backup.lock}"
exec 9>"$LOCK_FILE"
flock -w 3600 9 || die "1 小时内未取得备份锁，中止"
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
STATE_TMP="$(mktemp -d)"
STAGE=""
cleanup() {
  local rc=$?
  trap - EXIT
  if [ "$rc" -eq 0 ]; then
    write_status ok || rc=1
  else
    write_status failed || log "WARN: 无法记录失败状态"
  fi
  if [ -n "$STAGE" ] && [ -d "$STAGE" ] && [ ! -L "$STAGE" ]; then
    for file in labspace.dump casdoor.dump cropgenome.dump snapotter.dump; do
      rm -f -- "$STAGE/$file" "$STAGE/$file.err"
    done
  fi
  rm -rf -- "$STATE_TMP"
  exit "$rc"
}
write_status() {
  local outcome="$1" snapshots_available=false
  if [ -r "$PASS_FILE" ] && [ -f "$REPO/config" ]; then
    if restic snapshots --json >"$STATE_TMP/snapshots.json" 2>/dev/null; then snapshots_available=true; fi
  fi
  python3 "$SCRIPT_DIR/backup-status.py" "$STATUS_FILE" "$outcome" "$REPO" "$KEEP_WITHIN" "$SCOPE" "$STAGE_ROOT" "$snapshots_available" "$STATE_TMP/snapshots.json" "$STATE_TMP/backup.jsonl"
}
trap cleanup EXIT
[ -r "$PASS_FILE" ] || die "缺少备份口令文件"
mkdir -p "$XDG_CACHE_HOME"
log "备份范围：$SCOPE"

if [ ! -f "$REPO/config" ]; then
  log "初始化 restic 仓库：$REPO"
  mkdir -p "$REPO"
  restic init
fi

# 暂存目录用**固定名字**，不能用 mktemp 随机名。
#
# 原因：restic 的 forget 策略是**按分组**生效的，分组键包含“备份路径列表”。
# 每次备份都用随机目录名（stage.XXXXXX）的话，每个快照的路径列表都不同，
# 于是每个快照自成一组，--keep-daily/--keep-weekly 全部失效——仓库只增不减。
# 固定路径让同一 scope 的快照落进同一组，保留策略才真正起作用。
case "$STAGE_ROOT" in /*) ;; *) die "暂存根目录必须为绝对路径" ;; esac
[ "$STAGE_ROOT" != / ] && [ ! -L "$STAGE_ROOT" ] || die "暂存根目录不安全"
mkdir -p -- "$STAGE_ROOT/stage"
CANDIDATE="$STAGE_ROOT/stage"
[ ! -L "$CANDIDATE" ] && [ -d "$CANDIDATE" ] && [ -O "$CANDIDATE" ] || die "暂存目录不安全"
[ "$(realpath -e -- "$CANDIDATE")" = "$(realpath -e -- "$STAGE_ROOT")/stage" ] || die "暂存目录路径不安全"
chmod 700 "$CANDIDATE"
# 仅清理本流程已知产物，不递归删除未知路径。发现外来文件立即失败。
for file in labspace.dump casdoor.dump cropgenome.dump snapotter.dump; do
  [ ! -L "$CANDIDATE/$file" ] && [ ! -L "$CANDIDATE/$file.err" ] || die "暂存文件不安全"
  rm -f -- "$CANDIDATE/$file" "$CANDIDATE/$file.err"
done
[ -z "$(find "$CANDIDATE" -mindepth 1 -maxdepth 1 -print -quit)" ] || die "暂存目录包含未知文件"
STAGE="$CANDIDATE"

dump_pg() {
  local container="$1" user="$2" db="$3" out="$4" required="${5:-yes}"
  if ! podman inspect "$container" >/dev/null 2>&1; then
    if [ "$required" = yes ]; then log "ERROR: 必需数据库 $db 的容器不在运行"; return 1; fi
    log "跳过未安装的可选数据库 $db"
    return 0
  fi
  if ! podman exec "$container" pg_dump -U "$user" -d "$db" -Fc -Z 0 >"$STAGE/$out" 2>"$STAGE/$out.err"; then
    log "ERROR: $db 导出失败（详细信息不写入普通日志）"
    rm -f "$STAGE/$out" "$STAGE/$out.err"
    return 1
  fi
  # 未压缩 custom dump 让 restic 自己分块、压缩、去重；校验 TOC 后才能提交快照。
  if ! podman exec -i "$container" pg_restore -l <"$STAGE/$out" >/dev/null 2>&1; then
    log "ERROR: $db 导出文件无法读取"; return 1
  fi
  rm -f "$STAGE/$out.err"
  log "数据库已导出：$db ($(du -h "$STAGE/$out" | cut -f1))"
}

log "开始备份 → $REPO"
PG_FAIL=0
dump_pg lab-postgres postgres labspace labspace.dump || PG_FAIL=1
dump_pg lab-postgres postgres casdoor casdoor.dump || PG_FAIL=1
dump_pg lab-postgres postgres cropgenome cropgenome.dump || PG_FAIL=1
dump_pg lab-snapotter-postgres snapotter snapotter snapotter.dump no || PG_FAIL=1

# 多维表格已自研：数据就在 labspace 库（dt_* 表），已由上面的 labspace.dump 覆盖，
# 不再需要单独备份外部表格服务的数据库。

if [ "$PG_FAIL" -ne 0 ]; then
  die "至少一个数据库导出失败，终止本次备份（避免静默缺失）"
fi

EXTRA_ARGS=(
  # —— 安全：备份**绝不能**包含自己的解密口令与全套会话密钥。
  #    restic 仓库是 AES-256 加密的，但如果解密口令文件跟被加密的数据在同一个
  # 快照里，任何能读到仓库目录的主体（低权限账号、误挂载的共享目录、
  # 按文档同步到外部存储的异地副本）都能取出口令、解密全部快照，
  # 拿到所有用户的原始文件 + deploy/.env 里的会话签名密钥与服务令牌
  # → 等于「备份一份数据」变成「备份即全站沦陷」。
  #    口令只离线保存，密钥类文件一律排掉。
  #    用**精确路径**而不是 '**/*.env' 这类通配：用户数据目录里可能有
  #    名字带 .env/.key 的科研文件（真的存在），通配会把业务数据一起排掉。
  #    实测备份目标下需要排除的密钥文件只有这几个：
  --exclude="$PASS_FILE"
  --exclude='/etc/labspace/backup.key'        # restic 仓库解密口令
  --exclude='/etc/labspace/backup-git.env'    # 异地归档口令
  --exclude='/opt/labspace/deploy/.env'       # 会话签名密钥 / 服务令牌 / OIDC Secret
  --exclude='node_modules'
  --exclude='.venv'
  --exclude='venv'
  --exclude='__pycache__'
  --exclude='*.pyc'
  --exclude='.pytest_cache'
  --exclude='.ruff_cache'
  --exclude='.mypy_cache'
  --exclude='.git'
  --exclude='/opt/labspace/**/*.log'
  --exclude='/opt/labspace/**/*.tmp'
  # —— 减量：以下目录要么高频变动（备份价值低、还原时会被覆盖），
  #    要么可以重新生成（依赖、构建产物）。把它们排掉，仓库只留真正的资产。
  --exclude='*/node_modules'
  --exclude='*/.venv'
  --exclude='*/dist'
  --exclude='*/__pycache__'
  --exclude='/srv/lab/.trash'
  --exclude='/srv/labdata/qdrant'
  --exclude='/srv/labdata/labgo/trash'
  --exclude='/tmp'
  # —— 减量（基因组）：公共参考序列的**派生索引**体积远大于原始数据
  #    （三个物种光索引就 25 GB+），而且都能重新生成：
  #    *.bt2   BWA 索引（bwa index 几秒重建）
  #    *.nib2  JB﻿rowse 2bit 索引（faidx / jbrowse index 可重建）
  #    *X15_*  上游发布的比对索引二进制（由同目录 FASTA 派生）
  #    原始 FASTA / GTF / 注释全部保留，还原后可以直接用。
  --exclude='/srv/lab/genomes/**/*.bt2'
  --exclude='/srv/lab/genomes/**/*.nib2'
  --exclude='/srv/lab/genomes/**/*X15_*'
  --exclude-caches
  --one-file-system
)

if [ "$SCOPE" = "core" ]; then
  # 高频小范围：只覆盖真正会变的门户数据（文件源、知识库、数据库导出、ACL、口令配置）
  TAG=labspace-core
  TARGETS=(
    "$STAGE"
    /srv/lab
    /srv/labdata/labspace
    /etc/lab-go
    /etc/labspace
    /etc/systemd/system/lab-oidc-sync.service
    /etc/systemd/system/lab-backup.service
    /etc/systemd/system/lab-backup.timer
    /etc/systemd/system/lab-backup-core.timer
    /etc/nginx/sites-enabled/labspace.conf
  )
  # core 还要排掉公共参考基因组（47 GB，其中 25 GB 是可重建的索引）：
  # 它是**静态公开数据**，不属于"真正会变的门户数据"，由 daily 那条线兜底。
  EXTRA_ARGS+=( --exclude='/srv/lab/genomes' )
  # core：高频增量。保留窗口短（只留最近两天的核心快照 + 每小时一份），
  # 旧的核心快照交给 daily 那条线统一清理。
  RETENTION=(
    --keep-within "${LAB_BACKUP_CORE_KEEP_WITHIN:-2d}"
    --keep-daily "${LAB_BACKUP_CORE_KEEP_DAILY:-3}"
    --keep-hourly "${LAB_BACKUP_CORE_KEEP_HOURLY:-8}"
  )
else
  TAG=labspace-daily
  TARGETS=(
    "$STAGE"
    /srv/lab
    /srv/labdata/labspace
    /srv/labdata/bioinfo-training
    /srv/labdata/jbrowse
    /srv/labdata/labops
    /srv/labdata/labgo
    /srv/labdata/plot
    /srv/labdata/snapotter
    /opt/labspace
    /opt/labstack/services/bioinfo-training
    /opt/labstack/services/core
    /opt/lab-quantum
    /opt/lab-terminal
    /opt/labstack/services/snapotter
    /opt/labstack/services/docparse
    /opt/labstack/services/oikb
    /opt/labstack/services/research-api
    /opt/labstack/services/search
    /etc/labspace
    /etc/lab-go
    /etc/systemd/system/lab-oidc-sync.service
    /etc/systemd/system/lab-backup.service
    /etc/systemd/system/lab-backup.timer
    /etc/nginx/sites-enabled/labspace.conf
  )
  # daily：分层保留 —— 每天一份、每周一份、每月一份。
  # restic 本身是内容寻址去重的"增量备份"：相同块只存一次，
  # 所以每天全量扫描也不会让仓库线性膨胀；分层保留决定"保留哪些时间点"。
  RETENTION=(
    --keep-within "${LAB_BACKUP_DAILY_KEEP_WITHIN:-3d}"
    --keep-daily "${LAB_BACKUP_DAILY_KEEP_DAILY:-7}"
    --keep-weekly "${LAB_BACKUP_KEEP_WEEKLY:-4}"
    --keep-monthly "${LAB_BACKUP_KEEP_MONTHLY:-3}"
  )
fi

# 文件源若是 NAS 挂载，管理员可显式列出必须在线的挂载点。
# --one-file-system 不会遍历跨挂载的目录，所以要把各个挂载点作为独立目标。
read -r -a REQUIRED_MOUNTS <<<"${LAB_BACKUP_REQUIRE_MOUNTS:-}"
for mount in "${REQUIRED_MOUNTS[@]}"; do
  [[ "$mount" = /srv/lab/* || "$mount" = /srv/labdata/* ]] || die "备份挂载点必须在实验室数据路径内"
  mountpoint -q -- "$mount" || die "必需的数据挂载点未挂载：$mount"
  TARGETS+=("$mount")
done
[ -d /srv/lab ] && [ -d /srv/labdata/labspace ] || die "必需的数据目录不存在"
EXISTING=()
for target in "${TARGETS[@]}"; do
  if [ -e "$target" ]; then EXISTING+=("$target"); else log "跳过未安装的可选路径：$target"; fi
done
# backup --json 的 summary 提供实际新写入量；失败、部分备份不能进入保留策略。
restic backup --json "${EXTRA_ARGS[@]}" \
  --tag "$TAG" --host "$(hostname -s)" "${EXISTING[@]}" >"$STATE_TMP/backup.jsonl"

# forget/prune 与 check 都要拿写锁；上一个进程被杀时留下的死锁会让整次任务
# 在白备份之后报错退出。restic unlock 只清理"主机名+PID 都已不存在"的锁，
# 因此清完再重试一次是安全的，不会踩到真正在跑的备份。
run_step() {
  local desc="$1"
  shift
  if "$@"; then
    return 0
  fi
  log "WARN: $desc 失败，清理失效锁后重试一次"
  restic unlock >/dev/null 2>&1 || true
  "$@" || die "$desc 重试后仍失败"
}

# 完整性校验必须先于忘记/整理旧快照。失败时保留所有可恢复点。
if [ "${LAB_BACKUP_CHECK:-1}" = "1" ]; then
  run_step "完整性抽检" restic check --read-data-subset="${LAB_BACKUP_CHECK_SUBSET:-2%}"
else
  run_step "仓库结构检查" restic check
fi
# 仅当前主机、当前标签；路径清单变化不产生永久独立组，也不会裁剪其他主机。
run_step "保留策略清理" restic forget --group-by host,tags --host "$(hostname -s)" --tag "$TAG" "${RETENTION[@]}" --prune
log "备份完成（$SCOPE）"
