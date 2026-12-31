# 加密增量备份

LabSpace 使用 [restic](https://restic.net/) 做加密、去重、压缩的增量备份。

## 组成

| 项目 | 路径 |
| --- | --- |
| 备份仓库 | `/srv/labbackup/restic`（可用 `LAB_BACKUP_REPO` 覆盖） |
| 仓库口令 | `/etc/labspace/backup.key`（`0600 root:root`） |
| 备份脚本 | `/opt/labspace/ops/backup.sh` |
| 定时器 | `lab-backup.timer`，每日 03:20（随机延迟 ≤10 分钟）；`lab-backup-core.timer` 每日 02/08/14/20:15 |
| 状态文件 | `/srv/labdata/labgo/backup-status.json`（后台只读展示） |
| 缓存 | `/var/cache/lab-backup` |

备份内容：PostgreSQL 逻辑备份（labspace / casdoor / cropgenome / snapotter）、
`/srv/lab` 教学与用户文件、`/srv/labdata/bioinfo-training`、`/srv/labdata/jbrowse`、`/srv/labdata/labops`、
`/srv/labdata/labgo`、`/srv/labdata/plot`、`/srv/labdata/snapotter`、
项目源码与部署配置、`/etc/labspace`。依赖目录（`node_modules`、`.venv`、缓存）不进入备份。

## 常用操作

```bash
export RESTIC_PASSWORD_FILE=/etc/labspace/backup.key
export RESTIC_REPOSITORY=/srv/labbackup/restic
export XDG_CACHE_HOME=/var/cache/lab-backup

# 查看快照
restic snapshots

# 立即执行一次备份
systemctl start lab-backup.service
journalctl -u lab-backup.service -f

# 完整性校验（每次备份自动抽检 2%）
restic check

# 恢复单个文件到临时目录
restic restore latest --target /tmp/restore --include '/srv/lab/users/student01/example.txt'

# 恢复整个快照
restic restore latest --target /tmp/restore
```

数据库 dump 位于快照内的固定 `srv/labbackup/stage/`：

```bash
pg_restore -U postgres -d labspace --clean --if-exists labspace.dump
```

多维表格已自研，数据在 `labspace` 库的 `dt_*` 表里，随 `labspace.dump` 一起恢复，
不再有独立的外部表格服务需要单独还原。

JBrowse 静态数据与配置在 `/srv/labdata/jbrowse`，恢复后确认 nginx 的
`/jbrowse/` 指向该目录；流水线脚本与输出在 `/srv/labdata/labops`，绘图成品在
`/srv/labdata/plot`。

## 恢复演练（每次备份后建议抽检）

```bash
# 取出最新快照里的文档到临时目录
restic restore latest --target /tmp/lab-restore --include '/opt/labspace/docs/BACKUP.md'
restic restore latest --target /tmp/lab-restore --include '/srv/labbackup/stage/labspace.dump'
test -s /tmp/lab-restore/opt/labspace/docs/BACKUP.md && echo docs-ok
# 校验数据库 dump 可读（不导入）
pg_restore -l /tmp/lab-restore/srv/labbackup/stage/labspace.dump | head
rm -rf /tmp/lab-restore
```

## 保留策略

核心备份默认保留最近 2 天、3 份日快照和 8 份小时快照；完整备份默认最近 3 天、7 份日快照、4 份周快照、3 份月快照（策略组合取并集）。同主机同标签分组，不裁剪其他主机的数据。每次成功备份、数据库导出可读性验证、仓库完整性校验后才执行保留策略；手工删除需明确的唯一快照 ID，并保护该主机和标签的最后一个恢复点。日常维护不再独立裁剪仓库。
备份状态写入 `/srv/labdata/labgo/backup-status.json`，管理后台“备份与恢复”可直接查看磁盘余量与快照列表。
首次备份约 2.7 GiB（压缩比约 2.3×），后续为增量。

## 安全要求

1. **口令必须离线另存**：`/etc/labspace/backup.key` 丢失后仓库不可恢复。
2. **异地副本**：当前仓库与源数据在同一块磁盘上，只能防误删/误改，不能防磁盘故障。
   建议定期把仓库同步到外部存储，或把 `LAB_BACKUP_REPO` 指向挂载的异地目录。
3. 仓库与口令不要提交到代码仓库。


## 去重和同步边界

PostgreSQL 采用不压缩的 custom dump（`pg_dump -Fc -Z 0`），交由 restic 内容寻址分块和压缩，从而避免数据库预压缩扰乱跨快照的去重；`pg_restore -l` 先检查导出目录可读。该检查不能替代实际数据库恢复。管理员后台分别显示逻辑数据量、去重后新增量和压缩后的新增量，失败状态不视作成功恢复点。

如果数据位于 NAS 或其他嵌套挂载中，必须在宿主机备份服务配置中声明 `LAB_BACKUP_REQUIRE_MOUNTS`（空格分隔的 `/srv/lab/...` 或 `/srv/labdata/...` 挂载点）。任何声明的挂载掉线，本次任务失败并保留旧快照；这些挂载点独立加入目标，避免 `--one-file-system` 漏备。升级前在实际宿主机检查所有源目录/挂载、磁盘空间、外置副本和隔离恢复演练。

CI 的 `bash ops/test-backup-dedup.sh` 使用临时随机二进制文件与临时仓库，验证相同内容复用数据块、两份文件逐字节恢复、唯一快照删除和最后恢复点保护，并以模拟缺失数据库测试失败状态；永不访问生产备份。
