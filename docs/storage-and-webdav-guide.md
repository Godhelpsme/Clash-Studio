# Clash Studio 数据库部署（MySQL / PostgreSQL）、双向迁移与 WebDAV 云端备份指南

**简体中文** | **[English](storage-and-webdav-guide.en.md)**

Clash Studio 采用**可插拔三存储驱动架构**（`file` 本地文件模式 / `mysql` 数据库模式 / `postgres` 数据库模式），内置 **MySQL ⇄ PostgreSQL 在线双向直连迁移引擎**、原生 **WebDAV 云端快照同步** 与 **离线全量 JSON 备份包** 能力，兼顾本地 NAS/软路由轻量部署与无状态云容器平台（如 ClawCloud、Zeabur、Railway、Render、Fly.io、Kubernetes）高可用部署。

---

## 一、 三种存储引擎对比（`file` vs `mysql` vs `postgres`）

| 维度 | `STORAGE_DRIVER=file`（默认） | `STORAGE_DRIVER=mysql` | `STORAGE_DRIVER=postgres`（兼容 `pg` / `pq` / `postgresql`） |
| :--- | :--- | :--- | :--- |
| **适用场景** | 本地服务器、VPS、NAS 单机挂载目录部署 | 自建 MySQL 8.0+ / MariaDB / 阿里云 RDS / TiDB Serverless | 自建 PostgreSQL 14~17 / Neon / Supabase / Railway / Render PG |
| **数据存储位置** | `configs/`、`rules/`、`.backups/`、`.data/` 目录 | 自动创建的 4 张 UTF8MB4 表：`cs_configs`、`cs_rulesets`、`cs_backups`、`cs_settings` | 自动创建的 4 张原生 PG 表（`TIMESTAMPTZ` + `BIGSERIAL`）：`cs_configs`、`cs_rulesets`、`cs_backups`、`cs_settings` |
| **初始化要求** | 零外部依赖，开箱即用 | 首次连接自动建表并导入默认规则集种子 | 首次连接自动建表并导入默认规则集种子 |
| **与 Mihomo 共享卷兼容** | 原生共享目录 | 默认开启 `DB_MIRROR_LOCAL_FILES=true`，写库同时同步镜像到本地目录 | 默认开启 `DB_MIRROR_LOCAL_FILES=true`，写库同时同步镜像到本地目录 |

---

## 二、 MySQL 数据库持久化部署

### 1. Docker Compose 一键部署（启用 `mysql` Profile）

仓库根目录的统一编排文件 [`docker-compose.yml`](../docker-compose.yml) 内置了带健康检查的 MySQL 8.4 服务 Profile：

```bash
cp .env.example .env

# 编辑 .env 设置以下参数：
# COMPOSE_PROFILES=mysql
# STORAGE_DRIVER=mysql
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-random-32-char-secret
# MYSQL_PASSWORD=YourStrongMysqlPassword123!
# MYSQL_ROOT_PASSWORD=YourMysqlRootPassword123!

# 启动 MySQL 8.4 + Clash Studio（如需同机一并运行 Mihomo，可追加 --profile mihomo 或设 COMPOSE_PROFILES=mihomo,mysql）
docker compose --profile mysql up -d --build
```

### 2. 无状态云平台连接外部 MySQL / TiDB Serverless

```env
NODE_ENV=production
AUTH_ENABLED=true
AUTH_USERNAME=admin_user
AUTH_PASSWORD=YourStrongPassword123!
AUTH_JWT_SECRET=replace-with-random-32-char-secret

STORAGE_DRIVER=mysql
MYSQL_URL=mysql://user:password@gateway01.ap-northeast-1.prod.aws.tidbcloud.com:4000/clash_studio?ssl={"rejectUnauthorized":true}
DB_MIRROR_LOCAL_FILES=false
```

---

## 三、 PostgreSQL 数据库持久化部署

`STORAGE_DRIVER` 设为 `postgres`（或 `postgresql`、`pg`、`pq` 均可自动识别）即可启用 PostgreSQL 存储引擎。

### 1. Docker Compose 一键部署（启用 `postgres` Profile）

仓库根目录的统一编排文件 [`docker-compose.yml`](../docker-compose.yml) 内置了 `postgres:16-alpine` 健康检查与持久化卷 Profile：

```bash
cp .env.example .env

# 编辑 .env 设置以下参数：
# COMPOSE_PROFILES=postgres
# STORAGE_DRIVER=postgres
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-random-32-char-secret
# POSTGRES_PASSWORD=YourStrongPostgresPassword123!

docker compose --profile postgres up -d --build
```

启动后访问 `http://<服务器IP>:3000`，打开顶部 **「备份与存储」** 页面，即可看到绿色的 **`PostgreSQL 数据库驱动 | 运行正常`** 标识及当前 PostgreSQL 内核版本号。

> 如需在同一编排中同时运行同机 `metacubex/mihomo` 容器，直接叠加 Profile 执行 `docker compose --profile mihomo --profile postgres up -d --build`（或在 `.env` 中设置 `COMPOSE_PROFILES=mihomo,postgres`）即可，`DB_MIRROR_LOCAL_FILES=true` 会自动将 PostgreSQL 中的配置同步镜像至 `./configs` 供 Mihomo 容器直读。

### 2. 无状态云平台连接 Serverless PostgreSQL（Neon / Supabase / Railway）

```env
NODE_ENV=production
AUTH_ENABLED=true
AUTH_USERNAME=admin_user
AUTH_PASSWORD=YourStrongPassword123!
AUTH_JWT_SECRET=replace-with-random-32-char-secret

STORAGE_DRIVER=postgres
# 支持 POSTGRES_URL 或平台自动注入的 DATABASE_URL
POSTGRES_URL=postgresql://neondb_owner:password@ep-cool-sky.ap-southeast-1.aws.neon.tech/clash_studio?sslmode=require
DB_MIRROR_LOCAL_FILES=false
```

---

## 四、 MySQL ⇄ PostgreSQL 在线双向直连迁移

当你需要从 **MySQL 切换到 PostgreSQL**、从 **PostgreSQL 切换回 MySQL**，或从 **本地 `file` 目录一键上云入库** 时，无需导出 SQL 手工转换语法，直接使用内置的在线直连迁移工具即可完成跨数据库方言全量迁移：

### 1. 迁移范围（4 类核心数据全覆盖）

1. **全部多内核配置文件 (`cs_configs`)**：保留原始文件名、内核类型、完整内容与修改时间。
2. **全部自定义规则集 (`cs_rulesets`)**：保留 `.list` / `.json` / `.yaml` 内容与规则条数统计。
3. **历史修改备份记录 (`cs_backups`，可勾选)**：跨数据库完整保留历史回滚记录。
4. **系统设置与客户端订阅令牌 (`cs_settings`，可勾选)**：包含 Mihomo 联动配置、AES-256-GCM 加密的 WebDAV 凭据及客户端只读 `Sub Token`——**切换数据库后，所有手机/电脑/软路由客户端原有的订阅 URL 完全无需修改，零感知平滑切换！**

### 2. Web 界面一键双向互迁操作步骤

1. 登录 Clash Studio，进入顶部导航栏 **「备份与存储」**，定位到第 2 张卡片 **「数据库在线双向迁移（MySQL ⇄ PostgreSQL / 本地目录）」**。
2. 点击右上角快捷预设按钮：
   - 若当前运行在 MySQL 想迁往 PostgreSQL：点击 **「当前引擎 → PostgreSQL」**；
   - 若当前运行在 PostgreSQL 想迁往 MySQL：点击 **「当前引擎 → MySQL」**；
   - 若需在两个外部独立数据库之间互迁：点击 **「MySQL → PostgreSQL」** 或 **「PostgreSQL → MySQL」**（也可随时点击 **「⇄ 互换源与目标方向」** 一键调换源和目标）。
3. 填写外部数据库的连接参数（支持 **主机/端口/账号密码** 分项填写或直接粘贴 **`mysql://` / `postgresql://` 连接串 URI**，云数据库请勾选 `启用 SSL 加密连接`）。
4. 点击 **「测试目标连接」**（及「测试源连接」）：
   - 界面会实时返回目标数据库连通性、服务端版本号（如 `PostgreSQL 16.4` / `MySQL 8.4.3`）以及库内现有数据统计；即使是尚未建表的全新空库，系统也会在正式迁移时自动初始化全部表结构。
5. 选择迁移策略：
   - **合并覆盖同名项 (`Merge`)**：保留目标库中独有的其他文件，同名配置文件、规则集与设置按源库最新数据更新，历史备份按名称自动去重追加（推荐日常同步）。
   - **清空目标后全量镜像 (`Overwrite`)**：先清空目标库表数据，再写入与源库 100% 一致的镜像副本（推荐正式切库前做干净全量割接）。
6. 点击 **「立即执行在线迁移」**，看到成功统计横幅后，只需将容器环境变量切换为新的 `STORAGE_DRIVER=postgres`（或 `mysql`）并重启应用，即完成无缝切库！

---

## 五、 WebDAV 云端自动备份与一键恢复

无论当前运行在 `file`、`mysql` 还是 `postgres` 驱动下，都可以通过 WebDAV 将全量快照同步至私有网盘，且**备份快照与底层数据库解耦，天然支持跨驱动恢复**。

### 1. 常见 WebDAV 服务地址填写参考

| 网盘 / 服务 | WebDAV 服务地址 (`url`) 示例 | 认证注意事项 |
| :--- | :--- | :--- |
| **坚果云 (Jianguoyun)** | `https://dav.jianguoyun.com/dav` | 必须在坚果云「账户信息 -> 安全选项 -> 第三方应用管理」中生成**应用专用密码**，不可填登录密码 |
| **Alist / OpenList** | `http://<Alist地址>:5244/dav` | 使用开启了「WebDAV 读取/管理」权限的 Alist 账号密码 |
| **Nextcloud / ownCloud** | `https://<域名>/remote.php/dav/files/<用户名>` | 开启两步验证的账号请在个人安全设置中生成应用密码 |
| **群晖 Synology NAS** | `https://<群晖地址>:5006`（或 HTTP `5005`） | 需在套件中心启动 WebDAV Server 并授予对应共享文件夹读写权限 |

### 2. 在线配置步骤

1. 在 **「备份与存储」 -> 「WebDAV 云端备份与定时自动同步」** 卡片中填写 WebDAV 服务地址、远端备份目录（默认 `/clash-studio-backups`，不存在时自动通过 `MKCOL` 创建）、账号与应用密码（采用 AES-256-GCM 加密存储）。
2. 点击 **「测试 WebDAV 连接」** 验证通过后，可开启 **「启用定时自动备份」**，设置 **备份周期（小时）** 与 **最多保留快照数**，系统将在后台定时上传快照并自动清理超出保留份数的旧快照。
3. 在下方 **「WebDAV 云端历史快照列表」** 中，可随时对任意历史快照执行 **「一键恢复」**、**「下载」** 或 **「删除」**。

---

## 六、 离线全量 JSON 导入导出（跨隔离网络迁移）

如果源 MySQL 与目标 PostgreSQL 处于完全隔离、无法直接互通的内网环境中，也可以使用顶部卡片的离线快照功能完成迁移：
1. 在源实例点击 **「导出离线备份包 (.json)」** 下载全量快照文件；
2. 在目标实例点击 **「导入离线备份包恢复」** 上传该 `.json` 文件，即可将全部配置文件、自定义规则集与联动设置一键导入新的数据库引擎。
