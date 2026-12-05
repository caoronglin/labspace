# 生物信息学实习实训平台 —— 数据库设计文档

本文描述平台的 PostgreSQL 数据模型。权威来源只有两处：`backend/app/models.py`（ORM 定义）与 `backend/alembic/versions/2d7f4d463fb7_init.py`（实际迁移脚本）。文档中的字段、类型、默认值、约束均逐字取自这两处源码，不做推测性补充；本文不包含任何口令、密钥或连接凭据。

> **表数量说明（与需求口径的差异）**：需求描述为「31 张表」，并点名 `agent_config` 配置表。经逐表核对 `backend/app/models.py` 的 `__tablename__` 声明（`backend/app/models.py:56`–`backend/app/models.py:520`）与初始迁移脚本的 `op.create_table` 调用（`backend/alembic/versions/2d7f4d463fb7_init.py:23`–`backend/alembic/versions/2d7f4d463fb7_init.py:483`），**实际表数量为 30 张，不存在 `agent_config` 表**。本文按真实的 30 张表撰写；承载「平台级 JSONB 配置」职责的是 `system_settings`（`backend/app/models.py:508`），另有多张表使用 JSONB 列存放结构化配置（见 §7）。

---

## 1. 全局设计约定

| 约定 | 内容 | 来源 |
| --- | --- | --- |
| 主键 | 全部业务表使用 `id UUID`，Python 侧默认 `uuid4()`（`_uuid()` 辅助函数） | `backend/app/models.py:50-53` |
| 命名约定 | 主键 `pk_<table>`、唯一约束 `uq_<table>_<col>`、外键 `fk_<table>_<col>_<reftable>`、索引 `ix_<column_0_label>` | `backend/app/db.py:14-20` |
| 时间戳 | 除 `audit_events` 外均继承 `TimestampMixin`，含 `created_at` / `updated_at`，类型 `TIMESTAMP WITH TIME ZONE` | `backend/app/db.py:27-40` |
| 时区 | 一律 UTC；`utcnow()` 返回 `datetime.now(timezone.utc)` | `backend/app/db.py:23-24`、`backend/app/models.py:1-8` |
| 引擎 | `pool_size=10`、`max_overflow=20`、`pool_recycle=1800`、`pool_pre_ping=True` | `backend/app/db.py:43-56` |
| 会话 | `SessionLocal(autoflush=False, expire_on_commit=False)`；`get_db()` 每请求一个会话 | `backend/app/db.py:59-68` |
| 字符串长度 | 语义短名 `VARCHAR(32/64/128)`、长文本 `TEXT`、结构化配置 `JSONB` | `backend/app/models.py` 全文 |

**表清单（30 张）**

| 域 | 表 |
| --- | --- |
| 身份与权限 | `users`、`user_roles`、`user_profiles`、`user_sessions` |
| 班级 | `cohorts`、`cohort_members` |
| 教学 | `courses`、`course_modules`、`lessons`、`course_enrollments`、`labs`、`assignments` |
| 学习结果 | `submissions`、`submission_files`、`submission_reviews`、`learning_progress` |
| 数据资源 | `datasets`、`dataset_files`、`dataset_permissions`、`dataset_versions`、`reference_genomes` |
| 工作区与终端 | `workspaces`、`terminal_sessions`、`terminal_session_events`、`resource_profiles`、`resource_usage_records`、`environment_versions` |
| 平台运维 | `audit_events`、`notifications`、`system_settings` |

---

## 2. 身份与权限域

### 2.1 `users` — 用户主体（`backend/app/models.py:55`）
- 字段：`id UUID PK`；`external_id VARCHAR(255) NOT NULL UNIQUE`（门户 OIDC 的 `sub`）；`username VARCHAR(128) NOT NULL`；`display_name VARCHAR(255) NOT NULL DEFAULT ''`；`email VARCHAR(255) NULL`；`avatar VARCHAR(512) NULL`；`primary_role VARCHAR(32) NOT NULL DEFAULT 'student'`；`status VARCHAR(16) NOT NULL DEFAULT 'active'`；`locale VARCHAR(16) NOT NULL DEFAULT 'zh-CN'`；`last_login_at TIMESTAMP NULL`；`source_roles JSONB NOT NULL DEFAULT []`（OIDC 声明映射到的原始角色）。
- 约束/索引：`ix_users_external_id` 唯一索引（`backend/alembic/versions/2d7f4d463fb7_init.py:81`）。关联：1:N `user_roles`、`user_sessions`、`course_enrollments`、`submissions`、`notifications`；1:1 `user_profiles`、`workspaces`。

### 2.2 `user_roles` — 用户角色（`backend/app/models.py:76`）
- 字段：`id UUID PK`；`user_id UUID NOT NULL FK→users.id ON DELETE CASCADE`；`role VARCHAR(32) NOT NULL`（`administrator` / `instructor` / `teaching_assistant` / `student`）；`granted_by VARCHAR(128) NOT NULL DEFAULT 'system'`（`casdoor` 或管理员账号）。约束：`uq_user_roles_user_id_role`（同一用户同角色只能一条）。关联：N:1 `users`；授权判定在代码内完成，不建通用权限表（`backend/app/rbac.py:74-96`）。

### 2.3 `user_profiles` — 用户档案（`backend/app/models.py:88`）
- 字段：`id UUID PK`；`user_id UUID NOT NULL UNIQUE FK→users.id ON DELETE CASCADE`；`student_no`、`major`、`grade`、`institution`、`advisor`、`phone`、`bio`、`interests` 均为可空文本列。约束：`uq_user_profiles_user_id`；1:1 于 `users`。只含教学身份信息，不含凭据——口令由门户统一账号管理，本库不存。

### 2.4 `user_sessions` — 服务端会话（`backend/app/models.py:517`）
- 字段：`id UUID PK`；`user_id UUID NOT NULL FK→users.id ON DELETE CASCADE`；`token_hash VARCHAR(64) NOT NULL UNIQUE`（只存 SHA-256 摘要，不存原始 token）；`csrf_token VARCHAR(64) NOT NULL`；`expires_at`、`last_seen_at`（TIMESTAMP）；`ip_address VARCHAR(64) NULL`；`user_agent VARCHAR(512) NULL`；`is_active BOOLEAN NOT NULL DEFAULT true`。索引：`ix_user_sessions_token_hash` 唯一（`backend/alembic/versions/2d7f4d463fb7_init.py:202`）。关联：N:1 `users`；过期与空闲超时在读取时判定并置 `is_active=false`（`backend/app/security.py:93-115`）。

### 2.5 `cohorts` / `cohort_members` — 班级（`backend/app/models.py:107`、`backend/app/models.py:124`）
- `cohorts`：`id UUID PK`；`code VARCHAR(64) UNIQUE`；`name VARCHAR(255)`；`description TEXT NULL`；`start_date`/`end_date` TIMESTAMP NULL；`instructor_id UUID NULL FK→users.id`（**无 ON DELETE 动作**，见 §5）；`is_active BOOLEAN DEFAULT true`。`cohort_members`：`id UUID PK`；`cohort_id FK→cohorts.id ON DELETE CASCADE`；`user_id FK→users.id ON DELETE CASCADE`；唯一约束 `uq_cohort_members_cohort_id_user_id`。班级与课程之间**没有直接外键**，成员通过 `users` 间接与课程选课关联。

---

## 3. 教学数据域

### 3.1 `courses` — 课程（`backend/app/models.py:137`）
- 字段：`id UUID PK`；`code VARCHAR(64) UNIQUE`；`title VARCHAR(255)`；`category VARCHAR(64) DEFAULT 'linux'`；`summary TEXT NULL`；`objectives JSONB DEFAULT []`；`cover VARCHAR(512) NULL`；`instructor_id UUID NULL FK→users.id`；`status VARCHAR(16) DEFAULT 'published'`；`is_public BOOLEAN DEFAULT false`；`estimated_hours FLOAT DEFAULT 0`。
- 关联：1:N `course_modules`、`lessons`、`course_enrollments`；1:N `labs`、`assignments`、`datasets`（后三者外键无级联）。

### 3.2 `course_modules` — 课程模块（`backend/app/models.py:157`）
- 字段：`id UUID PK`；`course_id UUID NOT NULL FK→courses.id ON DELETE CASCADE`；`title VARCHAR(255)`；`description TEXT NULL`；`position INTEGER DEFAULT 0`；`content TEXT NULL`。约束：`uq_course_modules_course_id_position`（同一课程内模块序号唯一）。

### 3.3 `lessons` — 课时（`backend/app/models.py:171`）
- 字段：`id UUID PK`；`course_id UUID NOT NULL FK→courses.id ON DELETE CASCADE`；`module_id UUID NULL FK→course_modules.id`（无级联）；`title VARCHAR(255)`；`content TEXT NOT NULL DEFAULT ''`；`lab_id UUID NULL FK→labs.id`（无级联）；`position INTEGER DEFAULT 0`。课时把「课时」与「实训」绑在一起：`lab_id` 指向对应的实训定义。

### 3.4 `course_enrollments` — 选课（`backend/app/models.py:183`）
- 字段：`id UUID PK`；`course_id UUID NOT NULL FK→courses.id ON DELETE CASCADE`；`user_id UUID NOT NULL FK→users.id ON DELETE CASCADE`；`status VARCHAR(16) DEFAULT 'active'`；`progress FLOAT DEFAULT 0`。约束：`uq_course_enrollments_course_id_user_id`。该表同时是数据集可见性判定的依据（`backend/app/routers/datasets.py:32-63`）。

### 3.5 `labs` — 实训（`backend/app/models.py:194`）
- 字段：`id UUID PK`；`slug VARCHAR(128) UNIQUE`；`title VARCHAR(255)`；`category VARCHAR(64) DEFAULT 'rnaseq'`；`summary`/`introduction`/`background`/`expected_output` TEXT NULL；`objectives JSONB DEFAULT []`；`steps JSONB DEFAULT []`（**实操清单**：有序步骤数组，含 `id/title/command/description/expected_output`）；`validation_criteria JSONB DEFAULT []`（校验点）；`submission_requirements JSONB DEFAULT {}`（提交物要求）；`environment_id VARCHAR(64) DEFAULT 'bioinfo-base'`；`environment_version VARCHAR(32) DEFAULT '1.0.0'`；`resource_profile VARCHAR(32) DEFAULT 'standard'`；`dataset_slugs JSONB DEFAULT []`（引用的数据集 slug）；`course_id UUID NULL FK→courses.id`；`status VARCHAR(16) DEFAULT 'published'`；`duration_minutes INTEGER DEFAULT 60`。
- 权威内容源在 YAML：`backend/seed/labs/*.yaml`（文件头注明「实操清单（Lab Checklist）……本文件是教学内容的真源」），由 `backend/scripts/seed_content.py:312-360` 投影进库。
- 关联：N:1 `courses`（`course_id`，无级联）；1:N `assignments`、`lessons`（后两者外键无级联）。

### 3.6 `assignments` — 作业（`backend/app/models.py:220`）
- 字段：`id UUID PK`；`lab_id UUID NULL FK→labs.id`；`course_id UUID NULL FK→courses.id`；`created_by UUID NULL FK→users.id`；`title VARCHAR(255)`；`description TEXT NULL`；`due_at TIMESTAMP NULL`；`required_files JSONB DEFAULT []`；`max_score INTEGER DEFAULT 100`；`status VARCHAR(16) DEFAULT 'published'`。
- `lab_id`/`course_id`/`created_by` 三者均**无 ON DELETE 动作**。

---

## 4. 学习结果域

### 4.1 `submissions` — 学生提交（`backend/app/models.py:235`）
- 字段：`id UUID PK`；`assignment_id UUID NOT NULL FK→assignments.id ON DELETE CASCADE`；`user_id UUID NOT NULL FK→users.id ON DELETE CASCADE`；`status VARCHAR(16) DEFAULT 'draft'`；`notes TEXT NULL`；`submitted_at TIMESTAMP NULL`；`score FLOAT NULL`；`storage_path VARCHAR(512) NULL`（**只存落盘目录相对路径**）；`attempt INTEGER DEFAULT 1`。同一作业可多次提交（`attempt` 递增），无「一人一作业」唯一约束。

### 4.2 `submission_files` — 提交文件清单（`backend/app/models.py:256`）
- 字段：`id UUID PK`；`submission_id UUID NOT NULL FK→submissions.id ON DELETE CASCADE`；`filename VARCHAR(255)`；`stored_path VARCHAR(512)`；`size_bytes BIGINT DEFAULT 0`；`checksum VARCHAR(64) NULL`。只登记元数据，文件本体在文件系统上。

### 4.3 `submission_reviews` — 评阅记录（`backend/app/models.py:269`）
- 字段：`id UUID PK`；`submission_id UUID NOT NULL FK→submissions.id ON DELETE CASCADE`；`reviewer_id UUID NOT NULL FK→users.id`（无级联）；`status VARCHAR(16) DEFAULT 'submitted'`；`score FLOAT NULL`；`feedback TEXT NULL`。一次提交可有多条评阅历史，评阅人为 `administrator` / `instructor` / `teaching_assistant`（`backend/app/routers/submissions.py:179-208`）。

### 4.4 `learning_progress` — 学习进度（`backend/app/models.py:283`）
- 字段：`id UUID PK`；`user_id UUID NOT NULL FK→users.id ON DELETE CASCADE`；`entity_type VARCHAR(32)`（`course` / `lab` / `lesson`）；`entity_id UUID`（**多态引用，不建外键**）；`status VARCHAR(16) DEFAULT 'in_progress'`；`progress FLOAT DEFAULT 0`；`score FLOAT NULL`；`started_at`/`completed_at` TIMESTAMP NULL`。约束：`uq_learning_progress_user_id_entity_type_entity_id`。

---

## 5. 数据资源域

### 5.1 `datasets` — 数据集（`backend/app/models.py:300`）
- 字段：`id UUID PK`；`slug VARCHAR(128) UNIQUE`；`name VARCHAR(255)`；`category VARCHAR(64) DEFAULT 'raw'`；`organism`、`technology`、`file_format`、`reference_version` 可空；`description TEXT NULL`；`path VARCHAR(512) NOT NULL`（**相对 `shared_root` 的路径**）；`size_bytes BIGINT DEFAULT 0`；`file_count INTEGER DEFAULT 0`；`visibility VARCHAR(16) DEFAULT 'course'`；`course_id UUID NULL FK→courses.id`；`is_active BOOLEAN DEFAULT true`；`created_by UUID NULL FK→users.id`。

### 5.2 `dataset_files` / `dataset_versions` / `reference_genomes`
- `dataset_files`（`backend/app/models.py:325`）：`dataset_id FK→datasets.id ON DELETE CASCADE`；`filename VARCHAR(255)`；`relative_path VARCHAR(512)`；`size_bytes BIGINT DEFAULT 0`；`checksum VARCHAR(64) NULL`；`file_format VARCHAR(32) NULL`。
- `dataset_versions`（`backend/app/models.py:350`）：`dataset_id FK→datasets.id ON DELETE CASCADE`；`version VARCHAR(32)`；`notes TEXT NULL`；`checksum VARCHAR(64) NULL`；`size_bytes BIGINT DEFAULT 0`。
- `reference_genomes`（`backend/app/models.py:361`）：`dataset_id UUID NULL FK→datasets.id`（无级联）；`name VARCHAR(255)`；`organism`、`assembly VARCHAR(64)`、`annotation VARCHAR(128)` 可空；`path VARCHAR(512)`；`size_bytes BIGINT DEFAULT 0`。

### 5.3 `dataset_permissions` — 数据集授权（`backend/app/models.py:339`）
- 字段：`id UUID PK`；`dataset_id UUID NOT NULL FK→datasets.id ON DELETE CASCADE`；`subject_type VARCHAR(32)`（`role` / `course` / `user`）；`subject_id VARCHAR(255)`（角色名、课程 UUID 或用户 UUID 的字符串形式）；`permission VARCHAR(16) DEFAULT 'read'`。约束：`uq_dataset_permissions_dataset_id_subject_type_subject_id`；判定逻辑见 `backend/app/routers/datasets.py:32-63`。

---

## 6. 工作区、终端与平台域

### 6.1 `workspaces` — 用户工作区（`backend/app/models.py:376`）
- 字段：`id UUID PK`；`user_id UUID NOT NULL UNIQUE FK→users.id ON DELETE CASCADE`；`slug VARCHAR(64) UNIQUE`（内部稳定标识 `student_001` 形式，由 `workspace_slug_seq` 序列分配）；`path VARCHAR(512)`；`project_id BIGINT NULL`；`quota_bytes BIGINT DEFAULT 10737418240`（10 GiB）；`size_bytes BIGINT DEFAULT 0`；`file_count INTEGER DEFAULT 0`；`last_active_at TIMESTAMP NULL`；`is_active BOOLEAN DEFAULT true`。slug 生成见 `backend/app/workspaces.py:26-39`；配额档位来自 `resource_profiles.workspace_quota_bytes`。

### 6.2 `terminal_sessions` / `terminal_session_events`（`backend/app/models.py:396`、`backend/app/models.py:421`）
- `terminal_sessions`：`user_id FK→users.id ON DELETE CASCADE`；`workspace_id FK→workspaces.id ON DELETE CASCADE`；`status VARCHAR(16) DEFAULT 'active'`；`resource_profile VARCHAR(32) DEFAULT 'standard'`；`unit_name VARCHAR(128) NULL`（systemd 单元名）；`cgroup_path VARCHAR(256) NULL`；`pid INTEGER NULL`；`shell VARCHAR(64) DEFAULT '/bin/bash'`；`cwd VARCHAR(512) NULL`；`client_count INTEGER DEFAULT 0`；`last_activity_at`/`started_at`/`stopped_at` TIMESTAMP NULL；`exit_reason VARCHAR(255) NULL`；`environment_version VARCHAR(32) NULL`。
- `terminal_session_events`：`session_id FK→terminal_sessions.id ON DELETE CASCADE`；`event_type VARCHAR(32)`；`detail JSONB DEFAULT {}`。

### 6.3 `resource_profiles` / `resource_usage_records` / `environment_versions`
- `resource_profiles`（`backend/app/models.py:432`）：`key VARCHAR(32) UNIQUE`；`name VARCHAR(64)`；`cpu_quota VARCHAR(32) DEFAULT '100%'`；`memory_max VARCHAR(32) DEFAULT '1536M'`；`memory_swap_max VARCHAR(32) DEFAULT '0'`；`tasks_max INTEGER DEFAULT 256`；`io_weight VARCHAR(16) NULL`；`workspace_quota_bytes BIGINT DEFAULT 10737418240`；`is_default BOOLEAN DEFAULT false`；`description TEXT NULL`。默认值由 `backend/app/main.py:160-193` 幂等 upsert（`standard` / `advanced`）。
- `resource_usage_records`（`backend/app/models.py:448`）：`session_id UUID NULL FK→terminal_sessions.id ON DELETE SET NULL`；`workspace_id UUID NULL FK→workspaces.id ON DELETE SET NULL`；`cpu_percent FLOAT DEFAULT 0`；`memory_bytes BIGINT DEFAULT 0`；`disk_bytes BIGINT DEFAULT 0`；`process_count INTEGER DEFAULT 0`；`sampled_at TIMESTAMP NOT NULL`。
- `environment_versions`（`backend/app/models.py:461`）：`environment_id VARCHAR(64) INDEX`；`version VARCHAR(32)`；`path VARCHAR(512)`；`manifest_checksum VARCHAR(64) NULL`；`packages JSONB DEFAULT {}`（包名→版本）；`status VARCHAR(16) DEFAULT 'active'`；`installed_by VARCHAR(128) NULL`；`notes TEXT NULL`；唯一约束 `uq_environment_versions_environment_id_version`。版本号由包清单 SHA-256 前 8 位派生（`backend/app/main.py:213-258`）。

### 6.4 `audit_events` / `notifications` / `system_settings`
- `audit_events`（`backend/app/models.py:479`）：**不使用** `TimestampMixin`，只有 `created_at TIMESTAMP`（默认 `utcnow`），保证审计时间不可被 ORM 的 `onupdate` 改写；`actor_id UUID NULL FK→users.id ON DELETE SET NULL`；`actor_name VARCHAR(128) DEFAULT 'system'`；`action VARCHAR(64)`；`target_type VARCHAR(64) NULL`；`target_id VARCHAR(255) NULL`；`detail JSONB DEFAULT {}`；`ip_address VARCHAR(64) NULL`；`user_agent VARCHAR(512) NULL`。索引 `ix_audit_events_created_at`（`backend/alembic/versions/2d7f4d463fb7_init.py:96`）。
- `notifications`（`backend/app/models.py:496`）：`user_id UUID NULL FK→users.id ON DELETE CASCADE`（NULL 表示全员通知）；`level VARCHAR(16) DEFAULT 'info'`；`title VARCHAR(255)`；`body TEXT NULL`；`link VARCHAR(512) NULL`；`is_read BOOLEAN DEFAULT false`。`system_settings`（`backend/app/models.py:508`）：`key VARCHAR(128) PK`（**无 `id` 列**，主键即配置键）；`value JSONB NOT NULL DEFAULT {}`；`description TEXT NULL`；`updated_by VARCHAR(128) NULL`。这是平台级 JSONB 配置表。

---

## 7. ER 关系（ASCII）

```
                       ┌──────────────┐
                       │    users     │  external_id UNIQUE(OIDC sub)
                       └──────┬───────┘
        ┌──────────────┬───────┼────────┬───────────────┬──────────────┐
        │1:N           │1:1    │1:N     │1:1            │1:N          │1:N
   ┌────▼─────┐  ┌─────▼─────┐ ┌▼───────┐ ┌▼──────────┐ ┌▼──────────┐ │1:N
   │user_roles│  │user_prof..│ │user_.. │ │ workspaces │ │course_enr.│ │submissions
   └──────────┘  └───────────┘ │sessions│ └────┬──────┘ └─────┬─────┘ └────┬─────┘
                              └────────┘      │1:N            │            │1:N
                                       ┌──────▼───────┐  ┌────▼─────┐ ┌────▼──────┐
                                       │terminal_sess.│  │courses   │ │submission_│
                                       └──────┬───────┘  └────┬─────┘ │  files    │
                                              │1:N            │        └───────────┘
                                       ┌──────▼───────┐       │1:N
                                       │terminal_sess.│  ┌────▼──────┐
                                       │   _events    │  │course_mod.│
                                       └──────────────┘  └────┬──────┘
                                                            │1:N
       ┌──────────────────────── courses ───────────────────┼──────────────┐
       │ 1:N                     1:N                    1:N  │1:N          │1:N
 ┌─────▼─────┐  ┌──────────────┐  ┌──────┐  ┌──────────────▼┐ ┌─────────▼┐
 │  lessons  │  │labs          │  │assign-│  │datasets       │ │notifica- │
 │  (lab_id) │──│(实操清单 JSONB)│  │ments  │  │(path 相对路径)│ │tions     │
 └───────────┘  └──────┬───────┘  └───┬───┘  └───┬───────┬───┘ └───────────┘
                        │1:N           │1:N        │1:N   │1:N
                 ┌──────▼──────┐ ┌────▼─────┐ ┌───▼────┐ ┌▼──────────────┐
                 │assignments  │ │submissi..│ │dataset │ │dataset_       │
                 └─────────────┘ └──────────┘ │_files  │ │permissions    │
                                                └────────┘ └───────────────┘
```

补充关系：`lessons.module_id → course_modules.id`；`lessons.course_id → courses.id`（CASCADE）；`labs.course_id → courses.id`；`assignments.lab_id → labs.id`；`assignments.course_id → courses.id`；`datasets.course_id → courses.id`；`datasets.created_by → users.id`；`cohorts.instructor_id → users.id`；`cohort_members → cohorts/users`；`submission_reviews.reviewer_id → users.id`；`resource_usage_records → terminal_sessions/workspaces`（SET NULL）。

---

## 8. 外键与级联策略

**CASCADE（15 处）**——子对象随主体消失：`user_roles`、`user_profiles`、`user_sessions`、`workspaces`、`notifications`、`learning_progress`、`cohort_members`、`course_enrollments`、`course_modules`、`lessons.course_id`、`submissions`、`submission_files`、`submission_reviews.submission_id`、`terminal_sessions`、`terminal_session_events`、`dataset_files`、`dataset_permissions`、`dataset_versions`（`backend/app/models.py` 中各 `ForeignKey(..., ondelete="CASCADE")`）。

**SET NULL（3 处）**——保留历史但断开引用：`audit_events.actor_id`（删用户不删审计）、`resource_usage_records.session_id`、`resource_usage_records.workspace_id`。

**无 ON DELETE（RESTRICT 语义，7 处）**：`cohorts.instructor_id`、`courses.instructor_id`、`datasets.course_id`、`datasets.created_by`、`labs.course_id`、`assignments.course_id`、`assignments.lab_id`、`assignments.created_by`、`lessons.module_id`、`lessons.lab_id`、`reference_genomes.dataset_id`、`submission_reviews.reviewer_id`。**含义**：被引用的用户/课程/实验/数据集不能被直接删除（否则触发外键错误），必须先解绑；这是有意的「软引用」策略。

**级联的实际后果**：`users` 被删除会连带清掉其选课、提交、工作区与会话——这是不可逆操作，目前平台**没有提供删除用户的接口**（`backend/app/routers/admin.py` 只提供停用与改角色，`backend/app/routers/admin.py:208-257`）。

---

## 9. 唯一约束与索引清单

**唯一索引（2）**：`ix_users_external_id`（`users.external_id`，`backend/alembic/versions/2d7f4d463fb7_init.py:81`）、`ix_user_sessions_token_hash`（`user_sessions.token_hash`，`:202`）。

**唯一约束（14）**：

| 约束名 | 列 | 源码位置 |
| --- | --- | --- |
| `uq_cohorts_code` | `cohorts(code)` | `backend/app/models.py:112` |
| `uq_cohort_members_cohort_id_user_id` | `cohort_members(cohort_id,user_id)` | `backend/app/models.py:126` |
| `uq_courses_code` | `courses(code)` | `backend/app/models.py:141` |
| `uq_course_modules_course_id_position` | `course_modules(course_id,position)` | `backend/app/models.py:159` |
| `uq_course_enrollments_course_id_user_id` | `course_enrollments(course_id,user_id)` | `backend/app/models.py:185` |
| `uq_user_profiles_user_id` | `user_profiles(user_id)` | `backend/app/models.py:92` |
| `uq_user_roles_user_id_role` | `user_roles(user_id,role)` | `backend/app/models.py:78` |
| `uq_workspaces_user_id` / `uq_workspaces_slug` | `workspaces(user_id)` / `workspaces(slug)` | `backend/app/models.py:381`、`:384` |
| `uq_labs_slug` | `labs(slug)` | `backend/app/models.py:199` |
| `uq_datasets_slug` | `datasets(slug)` | `backend/app/models.py:303` |
| `uq_dataset_permissions_dataset_id_subject_type_subject_id` | `dataset_permissions(dataset_id,subject_type,subject_id)` | `backend/app/models.py:341` |
| `uq_learning_progress_user_id_entity_type_entity_id` | `learning_progress(user_id,entity_type,entity_id)` | `backend/app/models.py:285` |
| `uq_environment_versions_environment_id_version` | `environment_versions(environment_id,version)` | `backend/app/models.py:474` |
| `uq_resource_profiles_key` | `resource_profiles(key)` | `backend/app/models.py:436` |

**普通索引（2）**：`ix_environment_versions_environment_id`（`backend/alembic/versions/2d7f4d463fb7_init.py:38`）、`ix_audit_events_created_at`（`:96`）。**没有额外的二级索引**：按 `user_id`/`course_id` 的高频查询目前依赖唯一约束所带的索引，仓库中未定义其他 `Index()`（除 `audit_events` 一处外，见 `backend/app/models.py:493`）。

---

## 10. 迁移策略

- **迁移文件位置**：`backend/alembic/versions/`，脚本目录由 `backend/alembic.ini:2`（`script_location = alembic`）与 `backend/alembic/env.py:1-24` 指定。数据库 URL 不写在 ini 里，而是运行时从环境变量 `BIOINFO_DATABASE_URL` 读取后注入（`backend/alembic/env.py` 调用 `get_settings().database_url`）。
- **当前迁移链**：仅一个 revision `2d7f4d463fb7`（`backend/alembic/versions/2d7f4d463fb7_init.py:1-21`），`down_revision = None`，即它是基线迁移。
- **执行流程**：在 `backend/` 目录下执行 `alembic upgrade head`，把库从当前 revision 升到 `2d7f4d463fb7`。应用进程启动时**不会**自动执行迁移——`backend/app/main.py:47-62` 的 lifespan 只做建目录、seed 资源档位、记录环境版本（`backend/app/main.py:142-258`），因此升级必须由运维显式执行，避免多副本同时改表。
- **幂等性**：`alembic upgrade head` 本身幂等（重复执行无副作用，因为 `alembic_version` 已是 head）。应用侧的幂等由代码保证：`_seed_resource_profiles` 用「存在则更新、不存在则插入」的方式 upsert（`backend/app/main.py:160-193`）；`_record_environment_version` 按 `(environment_id, version)` 查重（`backend/app/main.py:213-258`）；`provision()` 对工作区创建是幂等的，遇到 slug 唯一冲突会重试（`backend/app/workspaces.py:42-74`）。
- **回滚**：`alembic downgrade base` 会执行 `downgrade()`，按依赖逆序 `DROP TABLE` 全部 30 张表（`backend/alembic/versions/2d7f4d463fb7_init.py:484-519`）。**这是破坏性操作，会丢失全部业务数据**；生产环境回滚前必须先做 `pg_dump` 备份。迁移本身不含数据回滚逻辑——回滚的是结构，不是数据。
- **命名一致性**：`backend/app/db.py:14-20` 的 `NAMING_CONVENTION` 与迁移里显式命名的约束名一致，因此 `alembic revision --autogenerate` 生成的增量迁移不会因为命名漂移而产生虚假 diff。

---

## 11. 时间与时区约定

- 库内所有时间列都是 `TIMESTAMP WITH TIME ZONE`，Python 侧统一用 `utcnow()`（`backend/app/db.py:23-24`）。展示层时区由前端/配置 `Asia/Shanghai` 决定，数据库不存本地时间（`backend/app/config.py:21`）。
- `created_at` / `updated_at` 由 `TimestampMixin` 提供：Python 默认值 `utcnow`，数据库端 `server_default=now()`（`backend/app/db.py:27-40`）；`updated_at` 额外带 `onupdate=utcnow`，在 ORM 更新该行时自动刷新。迁移脚本对两列都写了 `server_default=sa.text('now()')`（例：`backend/alembic/versions/2d7f4d463fb7_init.py:29-30`）。
- 例外：`audit_events` 只有 `created_at`，没有 `updated_at`，从表结构上保证审计行不可被改写时间（`backend/app/models.py:479-482`）。`resource_usage_records.sampled_at` 是采样时刻，由采集端写入（`backend/app/models.py:458`）。
- `user_sessions.expires_at` / `last_seen_at` 是会话时效判定的依据：绝对过期 `session_ttl_minutes`、空闲过期 `session_idle_minutes`（`backend/app/security.py:93-115`、`backend/app/config.py:49-50`）。

---

## 12. 测序文件为何不入库

- **原则**：`backend/app/models.py:1-8` 的模块说明写明「时区一律 UTC；测序文件绝不入库」。理由是 FASTQ/BAM/VCF 等文件体积在 GB 级，放入 PostgreSQL 会让备份、复制与 VACUUM 成本失控，而平台对这些文件只有「路径 + 元数据 + 校验和」的检索需求。
- **库的替代做法**：`datasets` 只保存 `path`（相对 `shared_root`）、`size_bytes`、`file_count`、`visibility`（`backend/app/models.py:300-323`）；`dataset_files` 只保存 `filename`、`relative_path`、`size_bytes`、`checksum`、`file_format`（`backend/app/models.py:325-337`）；`dataset_versions` 保存 `version`、`checksum`、`size_bytes`；`reference_genomes` 保存 `path` 与 `size_bytes`。原始文件本体在 `/srv/labdata/bioinfo-training/shared/` 下（`backend/app/config.py:53-58`）。
- **学生提交同理**：`submissions.storage_path` 与 `submission_files.stored_path` 只记录落盘位置，`size_bytes` 与 `checksum` 是可选的完整性信息（`backend/app/models.py:235-267`）。上传时文件名先剥掉目录成分再经 `safe_join` 校验（`backend/app/routers/submissions.py:115-129`），落盘目录为 `submissions_root/student_<uid8>/<submission_id>`。
- **读取路径**：数据集下载接口把 `path` 交给 `safe_shared_path()` 做越界与符号链接校验后才读文件（`backend/app/routers/datasets.py:165-183`、`backend/app/workspaces.py:115-132`）。

---

## 13. 教学数据与用户数据的边界

| 边界 | 教学数据 | 用户数据 |
| --- | --- | --- |
| 表 | `courses`、`course_modules`、`lessons`、`labs`、`assignments`、`datasets`、`dataset_files`、`dataset_permissions`、`dataset_versions`、`reference_genomes` | `users`、`user_roles`、`user_profiles`、`user_sessions`、`cohorts`、`cohort_members`、`workspaces`、`terminal_sessions`、`terminal_session_events`、`resource_usage_records`、`submissions`、`submission_files`、`submission_reviews`、`learning_progress`、`notifications` |
| 真源 | YAML（`backend/seed/courses/*.yaml`、`backend/seed/datasets/*.yaml`、`backend/seed/labs/*.yaml`）+ 人工创建 | 运行时由用户行为与 OIDC 身份产生 |
| 内容性 | 有教学语义的 JSONB：`labs.steps`（实操清单）、`labs.validation_criteria`、`labs.submission_requirements`、`assignments.required_files`、`courses.objectives` | 无教学内容型 JSONB：`users.source_roles`（OIDC 原始角色）、`audit_events.detail`（事件明细）、`terminal_session_events.detail`、`environment_versions.packages` |
| 归属 | `courses.instructor_id`、`cohorts.instructor_id`、`assignments.created_by`、`datasets.created_by` | `submissions.user_id`、`learning_progress.user_id`、`workspaces.user_id` |
| 边界规则 | 课程/实验/数据集的写入只允许 `administrator` 与 `instructor`（`backend/app/routers/courses.py:99-130`、`backend/app/routers/labs.py:93-133`、`backend/app/routers/datasets.py:127-163`） | 学生对自己的选课、进度、提交负责；他人的提交仅教学角色可读（`backend/app/routers/submissions.py:144-177`） |

**JSONB 配置表的用途小结**：平台级配置放 `system_settings`（`key` 主键 + `value JSONB`）；每台环境的包清单放 `environment_versions.packages`；审计与终端事件的可变明细放 `detail` JSONB。这些列都是**无 schema 的结构化附件**，不参与跨表关系查询；真正需要被外键和唯一约束保护的关系，一律建成独立关系表。

---

## 14. 当前未实现 / 未验证项

- **没有 `agent_config` 表**：全仓库检索无此表名；平台级配置落在 `system_settings`（`backend/app/models.py:508`）。
- **没有通用权限表**：RBAC 仅由 `user_roles` + 代码内判定实现，无按资源粒度的 ACL（`backend/app/rbac.py:74-96`）。
- **`learning_progress.entity_id` 是多态列**：无法用外键保证指向存在的课程/实验/课时（`backend/app/models.py:287-289`）。
- **文件内容的强一致性未做数据库侧保证**：`checksum` 可空，平台未提供校验和比对接口（`backend/app/models.py:263`、`:334`）。
- **`resource_usage_records` 的采样写入频率**由终端进程决定，本库不保证采样间隔恒定；表在当前版本主要用于记录而非计费（`backend/app/models.py:448-459`）。
- **多副本并发**：`bioinfo-api.service` 以 `--workers 2` 运行（`/etc/systemd/system/bioinfo-api.service`），但迁移与 seed 均需人工串行执行，尚无分布式迁移锁机制。
