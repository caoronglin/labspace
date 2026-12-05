# 资源管理 —— cgroups v2 委派、限额档位与磁盘配额

> 配套文档：`docs/architecture.md`、`docs/component-inventory.md`。本文数值均抄自真实文件（`/etc/bioinfo-training/resource-profiles.json`、`backend/app/config.py`、`backend/app/cgroup_helper.py`），系统现状来自 2026-11-02 的只读命令输出。不含口令。

## 1. 为什么用 delegated cgroup，而不是直接写 `/sys/fs/cgroup`

1. **权限**：`cgroup.procs`、`cgroup.subtree_control` 的写入需特权。业务 API 以 `bioinfo` 运行（`/etc/systemd/system/bioinfo-api.service:8`），**无法**自行创建子组。
2. **内核限制**：非委派父组下不能为后代强制限额，必须先完成委派。
3. **生命周期**：手写 cgroup 只是进程归属关系，systemd 不知情 → 进程泄漏不会被 `KillMode=control-group` 回收，也没有 `Restart=`/`TimeoutStopSec=` 语义。

因此平台路径是：**root 助手 → systemd-run → 临时单元 → pty-agent → bash**：

```
bioinfo-cgroup-helper.service (root)  →  systemd-run --slice=bioinfo.slice --unit=bioinfo-term-<sid> ...
   →  bioinfo-term-<sid>.service  →  bioinfo-pty-agent  →  bash -i
```

助手三步：① 校验 op/sid/cwd/sock/env；② 查档位表；③ 组装固定 `systemd-run` 命令。

关键设计：**限额由 root 侧按「档位名」查表得到，业务侧永远不能下发 `memory.max` 原始值**（`app/cgroup_helper.py:55` `load_profiles()`；档位文件 root 拥有、权限 0644）。助手只暴露 5 个固定 op（`app/cgroup_helper.py:241` `OPS` = spawn/stop/status/metrics/list），业务侧经 unix socket 调用（`app/terminal.py:58` `CgroupHelper.call()`）。

cgroup v2 现状（实测）：`stat -fc %T /sys/fs/cgroup` → `cgroup2fs`；`/sys/fs/cgroup/cgroup.subtree_control` → `cpuset cpu io memory hugetlb pids rdma misc`；`systemctl show bioinfo.slice -p ControlGroup -p Delegate` → `ControlGroup=/bioinfo.slice`、`Delegate=no`；`ls /etc/systemd/system/bioinfo.slice*` → 无输出（无 drop-in，slice 由 systemd 依 `--slice=` 自动创建）。

`Delegate=no` 是默认值；本平台**不依赖** `Delegate=yes`，因为限额通过 `systemd-run --property=` 直接设置（等价于静态 `MemoryMax=`/`CPUQuota=`），资源回收由 systemd 单元自身完成。

## 2. slice 与单元层级

```
/                                    ← 系统根 cgroup
└── bioinfo.slice                     ← systemd 自动创建的 slice
    ├── bioinfo-api.service           ← 业务 API（2 workers）
    ├── bioinfo-terminal.service      ← 终端网关（1 worker）
    ├── bioinfo-cgroup-helper.service ← root 助手
    └── bioinfo-term-<sid>.service    ← 每个学生终端一个临时单元
        └── bioinfo-pty-agent → bash -i
```

- slice 名固定 `bioinfo.slice`（`BIOINFO_CGROUP_SLICE`，助手单元 `:13`）；单元前缀固定 `bioinfo-term-`（`:14`）；`sid` 必须匹配 `^[a-z0-9_-]{1,48}$`，单元名唯一。

### 2.1 `systemd-run` 固定模板（照抄 `app/cgroup_helper.py:142-171`）

| 属性 | 值 | 行号 |
| --- | --- | --- |
| `--unit` | `bioinfo-term-<sid>` | `:143` |
| `--slice` | `bioinfo.slice` | `:144` |
| `--property=User` | `bioinfo` | `:145` |
| `--property=WorkingDirectory` | 学生工作区 cwd（已校验在 users root 之下） | `:146` |
| `--property=MemoryMax` | 档位 `memory_max` | `:147` |
| `--property=MemorySwapMax` | 档位 `memory_swap_max`（两档均 `0`） | `:148` |
| `--property=CPUQuota` | 档位 `cpu_quota` | `:149` |
| `--property=TasksMax` | 档位 `tasks_max`（缺省 256） | `:150` |
| `--property=MemoryAccounting` / `CPUAccounting` / `TasksAccounting` / `IOAccounting` | 均 `yes` | `:151-154` |
| `--property=KillMode` / `KillSignal` / `TimeoutStopSec` / `Restart` | `control-group` / `SIGTERM` / `10` / `no` | `:155-158` |
| `--property=StandardOutput` / `StandardError` | `journal` | `:159-160` |
| `--property=IOWeight` | 档位 `io_weight`（**可选**，当前两档均未配置） | `:163-165` |
| `--setenv` | 白名单环境变量逐个注入（`ENV_ALLOWLIST`，`:35-49` 共 12 键） | `:166-168` |
| 命令 | `[sys.executable, PTY_AGENT, "--sock", sock]` | `:169` |

### 2.2 PTY 通道

助手创建 unix socket `/run/bioinfo/pty-<sid>.sock`（`validate_sock()` 要求位于 `BIOINFO_RUN_DIR` 下、文件名匹配 `^[a-z0-9_.-]{1,64}\.sock$`）；`systemd-run` 拉起的 `bioinfo-pty-agent` 连该 socket，先发 4 字节 `b"FD"`，再用 `SCM_RIGHTS` 收 PTY slave fd（`backend/app/pty_agent.py`）。agent `fork()`；子进程 `setsid()` + `TIOCSCTTY` 建控制终端，`dup2` 到 fd 0/1/2，`execv("/bin/bash", ["bash","-i"])`；父进程 `waitpid()` 保持单元存活。终端网关持 master 侧，由 `TerminalManager` 双向转发与 resize（WebSocket 路由 `app/routers/terminal.py:238`）。

## 3. 资源档位 `/etc/bioinfo-training/resource-profiles.json`

权限 `-rw-r--r-- root:root`，709 字节，**root 拥有**——这是安全边界：业务进程只能读不能改。

| 字段 | 类型 | 含义 | 应用位置 |
| --- | --- | --- | --- |
| `_comment` | string | 注释，程序忽略 | — |
| `profiles` | object | 档位名 → 档位定义 | `cgroup_helper.py:55` |
| `<name>.name` | string | 中文显示名 | 前端 `/api/v1/admin/resource-profiles` |
| `<name>.cpu_quota` | string | systemd `CPUQuota=` | `--property=CPUQuota=` |
| `<name>.memory_max` | string | systemd `MemoryMax=` | `--property=MemoryMax=` |
| `<name>.memory_swap_max` | string | systemd `MemorySwapMax=`（`0`=禁用 swap） | `--property=MemorySwapMax=` |
| `<name>.tasks_max` | int | systemd `TasksMax=`（进程/线程上限） | `--property=TasksMax=` |
| `<name>.workspace_quota_bytes` | int | 工作区软配额（字节），**当前仅入库统计，不强制** | `app/models.py:432` |
| `<name>.description` | string | 人类可读描述 | 前端展示 |

生效链路：`workspaces.resource_profile_id` → 会话创建时读档位名 → `POST /run/bioinfo/cgroup.sock {"op":"spawn","profile":"standard",...}` → 助手查表 → `systemd-run` 下发限额。

**两档真实数值（照抄文件）**：

| 档位 | `name` | `cpu_quota` | `memory_max` | `memory_swap_max` | `tasks_max` | `workspace_quota_bytes` | `description` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `standard` | 标准 | `100%` | `1536M` | `0` | `256` | `10737418240`（10 GiB） | 1 核 / 1.5 GiB 内存 / 256 任务 / 10 GiB 工作区配额 |
| `advanced` | 进阶 | `200%` | `3072M` | `0` | `512` | `21474836480`（20 GiB） | 2 核 / 3 GiB 内存 / 512 任务 / 20 GiB 工作区配额 |

DB `resource_profiles` 实测 **2 行**（由 `app/main.py:160` `_seed_resource_profiles()` 幂等写入）。

## 4. 配额生效的验证方法

```bash
# 1) 列出所有 bioinfo-term-* 单元
systemctl list-units 'bioinfo-term-*' --no-pager

# 2) systemd 归一化后的真实限额
systemctl show bioinfo-term-<sid>.service \
  -p MemoryMax -p MemorySwapMax -p CPUQuotaPerSecUSec -p TasksMax \
  -p ControlGroup -p User -p WorkingDirectory -p KillMode

# 3) 直接读内核 cgroup 文件（权威值）
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/memory.max      # standard→1610612736, advanced→3221225472
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/memory.swap.max  # 两档均为 0（禁用 swap）
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/memory.current   # 实时用量
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/cpu.max          # "100000 100000" = 1 核；"200000 100000" = 2 核
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/pids.max         # 256 / 512
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/pids.current
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/io.max           # "max"（未配 IOWeight）
cat /sys/fs/cgroup/bioinfo.slice/bioinfo-term-<sid>.service/memory.events    # max 计数增长=曾触顶
```

- `memory.max` 单位是字节：`1536M` → `1610612736`；`3072M` → `3221225472`。
- `cpu.max` 格式 `<quota> <period>`；`cpu.max` 为 `max` 表示不限（当前两档均有限额）。
- 通过平台 API 观察（均为只读上报）：`curl -s http://127.0.0.1:8101/api/v1/terminal/health`、`curl -s http://127.0.0.1:8100/api/v1/terminal/capacity`（`app/routers/terminal.py:220-234`，含 `maxSessions`/`totalMemoryMb`/`totalCpus`/`idleTimeoutMinutes`）。单会话实时用量由助手 `metrics` op 读 cgroup 文件得到（`cgroup_helper.py:203`）。

手工构造验证（建议测试机）：终端内 `python3 -c 'x=bytearray(1600*1024*1024)'`，宿主机观察 `memory.current` 逼近 `1610612736` 且进程被 OOM kill，`dmesg` 有 oom-kill 记录。单元 `Restart=no`，触顶后会话应判失败并由网关回收。

## 5. 磁盘配额：ext4 project quota

### 5.1 当前状态（实测输出）

```
$ findmnt -no FSTYPE,OPTIONS,SOURCE /srv/labdata
ext4 rw,noatime /dev/sdb1
$ findmnt -T /srv/labdata
TARGET     SOURCE    FSTYPE OPTIONS
/srv/labdata /dev/sdb1 ext4   rw,noatime
$ tune2fs -l /dev/sdb1 | grep -i project
（无输出，退出码 1 —— 文件系统无 project 特性）
$ tune2fs -l /dev/sdb1 | grep -i features
Filesystem features:      has_journal ext_attr resize_inode dir_index orphan_file
                          filetype needs_recovery extent 64bit flex_bg
                          metadata_csum_seed sparse_super large_file huge_file
                          dir_nlink extra_isize metadata_csum orphan_present
```

文件系统 `/dev/sdb1` → `/srv/labdata`，卷标 `labdata`，UUID `8a3277b2-69df-43a9-ad5d-af6502512597`，block size 4096；`df -P` 显示总量 1443837376 KB（约 1.3 TiB）、已用 51806284 KB、可用 1318614492 KB、使用率 4%。

> **结论：ext4 project quota 当前未启用 / 未验证。**

### 5.2 因此工作区配额目前只是「软配额」

`resource_profiles.workspace_quota_bytes` 与 `workspaces.quota_bytes` **只写入数据库**，用量靠 `app/workspaces.py:135` `dir_usage()` 只读扫描。**当前未实现** `setquota` 调用，**当前未实现** ext4 project quota 强制。风险：单个学生可把 1.3 TiB 共享盘写满，影响全班。

### 5.3 如何启用（完整步骤）

> ⚠️ **风险警告**：启用 project quota 需要**离线卸载** `/srv/labdata` 才能重挂载施加 `prjquota`，会中断所有学生会话与平台服务；`tune2fs -O project` 修改超级块特性，部分内核版本要求文件系统已卸载。**严禁在生产环境直接照做**——先在测试机或备份完成后的维护窗口操作，并预留回滚时间。

```bash
# 第 1 步：工具
apt-get install -y quota          # 提供 setquota / repquota / quotacheck

# 第 2 步：维护窗口，停服并确认无人占用
systemctl stop bioinfo-terminal bioinfo-api bioinfo-cgroup-helper
fuser -vm /srv/labdata

# 第 3 步：离线卸载（busy 时先停占用进程，不要直接 -l 强卸）
umount /srv/labdata

# 第 4 步：开启特性并重挂
tune2fs -O project /dev/sdb1
mount -o prjquota /srv/labdata

# 第 5 步：为每个学生目录分配 project id
#   project id 绑定一个顶层目录，该目录下所有文件共享同一配额池
cat > /etc/projects <<'EOF'
1001:/srv/labdata/bioinfo-training/users/student_001
1002:/srv/labdata/bioinfo-training/users/student_002
1003:/srv/labdata/bioinfo-training/users/student_003
EOF
for spec in $(awk -F: '{print $1" "$2}' /etc/projects); do
  set -- $spec
  chattr +P $1 "$2"            # 或 setfattr -n user.project -v $1 "$2"
done
setquota -P student_001 10485760 11010048 0 0 /srv/labdata/bioinfo-training/users/student_001
#                ↑10 GiB 软限      ↑硬限(留 5% 余量)  ↑inode软 ↑inode硬(0=不限)
# 进阶档 20 GiB → soft 20971520 / hard 22020096
# 共享区(shared/、submissions/)不要分配 project id，保持根 project 无限额

# 第 6 步：验证
tune2fs -l /dev/sdb1 | grep -i project          # 期望 features 含 project
findmnt -no FSTYPE,OPTIONS /srv/labdata          # 期望含 prjquota
quotacheck -v -u /srv/labdata                    # 扫描写入配额统计（耗时长）
repquota -P -s /srv/labdata                      # 期望看到 project 的使用量/限额
# 实测：在学生目录内 dd if=/dev/zero of=big.bin bs=1M count=11000
#   → 写满约 10 GiB 后报 "No space left on device" / "Quota exceeded"
curl -s http://127.0.0.1:8100/api/v1/workspaces/me -H "Cookie: <会话>"   # 注意：该值来自 dir_usage()，与内核统计是两套口径
systemctl start bioinfo-cgroup-helper bioinfo-terminal bioinfo-api
```

回滚：停服 → `umount` → `tune2fs -O ^project /dev/sdb1` → 以原选项 `mount` → 起服务（`/etc/projects` 条目与 `chattr +P` 标记可保留）。

### 5.4 与代码的衔接（当前未实现）

1. 工作区 provision 时按 `user_id` 分配 project id 并写 `.project`——需要特权路径，**当前 cgroup-helper 的 5 个 op 里没有这一项**，需新增 op 或独立特权工具；
2. `setquota -P` 调用并与 `resource_profiles.workspace_quota_bytes` 对齐；
3. `dir_usage()` 与 `repquota` 结果合并展示。

以上三点**当前均未实现**，本文只给方案与验证步骤。

## 6. 全局准入控制

| 常量 | 值 | 位置 | 含义 |
| --- | --- | --- | --- |
| `global_max_active_sessions` | `10` | `config.py:79` | 全平台同时活动会话上限 |
| `global_reserved_memory_mb` | `4096` | `config.py:80` | 为平台自身预留的内存 |
| `global_total_memory_mb` | `24576` | `config.py:81` | 平台可用内存总预算（24 GiB） |
| `global_total_cpus` | `12` | `config.py:82` | 平台可用 CPU 总数（12 核） |
| `terminal_max_sessions_per_user` | `1` | `config.py:77` | 字段存在，**当前未在准入处生效** |
| `terminal_idle_timeout_minutes` | `60` | `config.py:76` | 空闲回收阈值 |
| `default_resource_profile` | `standard` | `config.py:84` | 默认档位 |

环境变量覆盖名：`GLOBAL_MAX_ACTIVE_SESSIONS`、`GLOBAL_RESERVED_MEMORY_MB`、`GLOBAL_TOTAL_MEMORY_MB`、`GLOBAL_TOTAL_CPUS`（见 `platform.env`）。

准入判定（`app/terminal.py:286-291`）：`len(self.active) >= settings.global_max_active_sessions` 即拒绝，**当前实际生效的准入条件只有这一条**。`TerminalManager` 预留了 `admission_check` 回调钩子，但 `app/routers/terminal.py` 的 `POST /sessions` **未传入该回调**，因此基于 CPU/内存总和的准入判定**当前未实现**；`global_total_memory_mb`/`global_total_cpus` 目前仅作为只读上报值出现在 `GET /api/v1/terminal/capacity`（`app/routers/terminal.py:220-234`）。

两层配合：请求建会话 → 准入（活动会话数 < 10）→ 分配档位 → `systemd-run` 建单元（内存/CPU/任务数被硬限）→ 空闲 > 60 min 由 `app/main.py:289` 与 `app/terminal_app.py:66` 两个 reaper 回收。

## 7. 共享 Mamba 环境与学生可写范围

实测布局：`/srv/labdata/bioinfo-training/`（root:bioinfo drwxr-x---）下 `shared/`（root:root drwxr-xr-x，全班只读，含 `raw/`、`reference/`、`annotation/`、`databases/` 与 `mamba/envs/bioinfo-base/`，其 `bin/` 含 R、Rscript、STAR、STAR-avx、STAR-long）、`users/student_001..006`（bioinfo:bioinfo drwxr-x---，下含 `workspace/scripts/results/notebooks/logs`）、`submissions/`（bioinfo:bioinfo drwxr-x---）、`system/{logs,backups,metadata}/`（bioinfo:bioinfo drwxr-x---）。

只读策略：共享区与 Mamba 环境 root 拥有、模式 0755，学生进程以 `bioinfo` 运行（`systemd-run --property=User=bioinfo`，`cgroup_helper.py:145`）**无法写入**；`app/workspaces.py:129` `safe_shared_path()` 校验学生请求的共享路径必须落在共享根之下，防 `..` 穿越。平台写学生 `.bashrc`（`app/workspaces.py:84`，权限 0644）注入 `MAMBA_ROOT_PREFIX`、`CONDA_PREFIX`、`CONDA_DEFAULT_ENV` 与 `PATH`，把共享环境接入 PATH。路径常量：`config.py:64` `mamba_root`、`:65` `mamba_env_name`=`bioinfo-base`、`:66-68` `mamba_env_path`。`/opt/micromamba/bin`（`app/terminal.py:41`）在目录存在时注入 PATH，供学生在**自己目录**内建私有环境（不写共享环境）。

## 8. 状态汇总

| 项目 | 状态 |
| --- | --- |
| cgroups v2 + `systemd-run` 委派建组 | ✅ 已实现并生效 |
| 按档位设置 CPU/内存/任务数限额 | ✅ 已实现（`cgroup_helper.py:142-171`） |
| 空闲 60 分钟回收会话 | ✅ 已实现（`app/main.py:289`、`app/terminal_app.py:66`） |
| 全局最大会话数 10 的准入 | ✅ 已实现（`app/terminal.py:286-291`） |
| 按 CPU/内存总预算拒绝新会话 | ❌ **当前未实现**（钩子存在，路由未接） |
| 单用户最大会话数（配置项存在） | ❌ **当前未在准入处生效** |
| IO 带宽限制（`IOWeight`） | ⚠️ 代码支持（`:163-165`），**当前两档均未配置** |
| 工作区磁盘配额强制 | ❌ **当前未实现**（仅统计） |
| ext4 project quota | ❌ **当前未启用/未验证**（`tune2fs -l \| grep -i project` 无输出） |
| GPU 调度 | ❌ **当前未实现** |
