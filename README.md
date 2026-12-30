# Clash Studio

**简体中文** | **[English](README.en.md)**

一站式多内核代理配置工作台，集 **可视化配置编辑**、**多协议节点转换**、**多内核模板注入**、**规则集在线管理**、**MySQL / PostgreSQL 双数据库持久化与双向迁移** 及 **客户端订阅直链托管** 于一体，全面支持 **Mihomo (Clash Meta)**、**sing-box**、**dae** 与 **honk** 四类主流内核。

---

## 核心特性

- **Mihomo 可视化与源码双模编辑**
  - 按模块表单化管理基础、网络、TUN、DNS、嗅探、`proxy-providers`（代理订阅）、`proxies`（代理节点）、`proxy-groups`（策略组）、`rule-providers`（规则集）与 `rules`（路由规则）。
  - 完整适配现代 Mihomo 特性：原生支持 `smart` 智能权重策略组（含 LightGBM / 会话保持参数）、`include-all` 全节点聚合、`use` 订阅引用及港/日/狮城/美快捷筛选正则预设。
  - 支持在「可视化表单」与「源码模式」间随时切换；源码保存完整保留原始注释与 YAML 锚点（支持 `<<` Merge Key 解析）。
- **多内核模板中心与一键节点注入**
  - 内置 **Mihomo**、**sing-box (1.12 ~ 1.14)**、**dae**、**honk** 共 17 套开箱即用的分流配置模板，涵盖桌面端、移动端、Linux 透明网关、防 DNS 泄漏与链式代理等场景。
  - 支持输入订阅链接或粘贴分享链接一键注入模板：针对 `sing-box` 模板可自动将节点转换为原生 `outbound` 结构并按地区归类写入策略组，无需额外部署外部转换服务。
  - 内置 **Mihomo Smart 训练工具箱**，支持在线查阅与导出 LightGBM 权重模型（`Model.bin`）训练脚本。
- **多协议分享链接与远程订阅解析**
  - 纯前端零延迟解析 `vless`、`vmess`、`ss`、`ssr`、`trojan`、`hysteria`、`hysteria2` (`hy2`)、`tuic` 8 种协议分享链接。
  - 支持带 SSRF 内网安全防护的远程订阅 URL 拉取，自动识别分享链接、Base64 编码订阅与 Clash/Mihomo YAML 格式，并解析展示订阅已用流量与到期时间。
- **规则集管理与客户端订阅直链分发**
  - 在线创建、编辑和校验 `.list`、`.json`（sing-box SRS 规则源）与 `.yaml` 规则集，一键生成配置引用片段。
  - 提供独立于后台管理密码的只读订阅令牌（`Sub Token`，支持在线轮换），客户端可直接通过 URL 订阅拉取配置文件与托管规则集。
- **Mihomo 容器 / 内核无缝热重载联动**
  - 原生对接 Mihomo `external-controller` 接口，支持「同机 Docker 共享卷路径重载 (`path`)」与「跨机 HTTP 内容远程推送 (`payload`)」两种模式，保存配置即可自动热重载生效。
- **可插拔 File / MySQL / PostgreSQL 三存储引擎、双向迁移与 WebDAV 云端备份**
  - 支持 `STORAGE_DRIVER=file | mysql | postgres`（同时兼容 `postgresql` / `pg` / `pq` 别名）：数据库连接后自动建表并将配置、规则集、历史版本及系统设置全量落库，可选本地目录镜像写盘以兼容同机 Mihomo 共享卷，轻松适配无状态云容器与 Serverless 数据库（TiDB Serverless、Neon、Supabase、RDS）。
  - **MySQL ⇄ PostgreSQL 在线双向直连迁移**：在 Web 界面「备份与存储」中直接填写或测试源/目标数据库连接，支持一键将全部配置、规则集、历史版本与订阅 `Sub Token` 在 MySQL、PostgreSQL 与本地文件目录间双向无损互迁（客户端订阅链接零中断）。
  - 内置原生 WebDAV 客户端（兼容坚果云、Alist/OpenList、Nextcloud、群晖等），支持手动一键备份恢复、定时自动同步、云端快照保留份数自动清理及离线 JSON 全量导入导出。
- **高性能与生产级安全**
  - 前端采用虚拟滚动表格与 Web Worker 异步序列化，后端采用 `worker_threads` 线程池解析大体积 YAML（支持任务超时自恢复与 YAML Alias 炸弹防护）。
  - 保存或删除配置文件与规则集前自动生成历史版本备份。
  - 支持可选登录鉴权（HS256 JWT + HttpOnly Cookie）、时序安全凭据比对、IP 登录防暴力破解限流，以及生产环境弱口令拒绝启动保护。

---

## 技术栈

- **前端**：Vue 3、TypeScript、Vite、Element Plus、Pinia、Vue Router、`vue-virtual-scroller`
- **后端**：Node.js (ESM)、Express、Joi、`js-yaml`、`mysql2`、`pg` (node-postgres)、原生 WebDAV 客户端、`worker_threads`、Pino、`lru-cache`
- **部署与测试**：Docker 多阶段构建、Docker Compose (单机 / Nginx / Mihomo / MySQL / PostgreSQL)、Node.js Test Runner + Supertest

---

## 快速开始

### 方式一：本地开发（前后端热更新）

前置要求：Node.js 18+

```bash
# 安装根目录、后端及前端依赖
npm install
cd backend && npm install
cd ../frontend && npm install
cd ..

# 同时启动后端 API (3000) 与前端开发服务器 (5173)
npm run dev
```

- 前端开发地址：http://localhost:5173
- 后端服务地址：http://localhost:3000

> Windows 环境下也可直接双击或执行 `start.bat`。

### 方式二：本地生产运行（单端口静态托管）

```bash
# 构建前端产物并同步至 backend/public
npm run build

# 启动服务
npm start
```

访问：http://localhost:3000

### 方式三：Docker 单容器部署

```bash
docker build -t clash-studio .

docker run -d \
  -p 3000:3000 \
  -v ./configs:/app/configs \
  -v ./rules:/app/rules \
  -v ./.backups:/app/.backups \
  -v ./.data:/app/.data \
  -e AUTH_ENABLED=true \
  -e AUTH_USERNAME=admin_user \
  -e AUTH_PASSWORD=YourStrongPassword123! \
  -e AUTH_JWT_SECRET=replace-with-random-32-char-secret \
  --name clash-studio \
  clash-studio
```

### 方式四：Docker Compose 一键编排（基于 Profiles 自由组合单机 / Mihomo / MySQL / PostgreSQL）

仓库通过单一的 [`docker-compose.yml`](docker-compose.yml) 原生支持 **Docker Compose Profiles**，无需维护多份编排文件即可按需启用或自由叠加组件：

```bash
# 1. 复制并修改环境变量配置（必填 AUTH_USERNAME / AUTH_PASSWORD / AUTH_JWT_SECRET）
cp .env.example .env

# 场景 A：仅启动 Clash Studio（默认 file 本地文件模式，多阶段自动构建，无需宿主机装 Node）
docker compose up -d --build

# 场景 B：Clash Studio + 同机 Mihomo 容器共享配置卷热重载
# （在 .env 中设置 MIHOMO_CONTROLLER_URL=http://mihomo:9090 与 MIHOMO_AUTO_RELOAD=true）
docker compose --profile mihomo up -d --build

# 场景 C：Clash Studio + MySQL 8.4 数据库持久化
# （在 .env 中设置 STORAGE_DRIVER=mysql 与 MYSQL_PASSWORD）
docker compose --profile mysql up -d --build

# 场景 D：Clash Studio + PostgreSQL 16 数据库持久化
# （在 .env 中设置 STORAGE_DRIVER=postgres 与 POSTGRES_PASSWORD）
docker compose --profile postgres up -d --build

# 场景 E：多 Profile 自由叠加（例如 Mihomo + PostgreSQL 16 同机一体化运行）
docker compose --profile mihomo --profile postgres up -d --build
```

> **提示**：你也可以直接在 `.env` 中配置 `COMPOSE_PROFILES=mihomo,postgres`（按需填写），此后只需执行 `docker compose up -d` / `docker compose down` 即可自动管理所选服务组合。
>
> - 完整的双容器共享卷热重载、跨服务器远程推送及 Linux 旁路由 TUN 模式教程：**[Mihomo Docker 部署与热重载指南](docs/mihomo-docker-guide.md)**（[English Version](docs/mihomo-docker-guide.en.md)）
> - 完整的 MySQL / PostgreSQL 部署、Serverless 云数据库接入、**MySQL ⇄ PostgreSQL 在线双向互迁** 及 WebDAV 自动备份教程：**[数据库部署（MySQL / PostgreSQL）、双向迁移与 WebDAV 备份指南](docs/storage-and-webdav-guide.md)**（[English Version](docs/storage-and-webdav-guide.en.md)）

---

## 环境变量说明

| 变量名 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `COMPOSE_PROFILES` | 空 | Docker Compose 默认启用的可选组件（支持 `mihomo`、`mysql`、`postgres`，多个用逗号分隔，如 `mihomo,postgres`） |
| `CONFIGS_DIR` | `./configs` | Docker Compose 下宿主机配置挂载目录（与 `mihomo` Profile 容器共享挂载） |
| `PORT` | `3000` | 服务监听端口（Docker Compose 下为宿主机映射端口） |
| `AUTH_ENABLED` | `false`（Compose 默认 `true`） | 是否开启管理后台登录鉴权 |
| `AUTH_USERNAME` | `admin`（生产环境必填） | 管理后台登录用户名（生产环境开启鉴权时禁止使用默认 `admin/admin`） |
| `AUTH_PASSWORD` | `admin`（生产环境必填） | 管理后台登录密码 |
| `AUTH_JWT_SECRET` | 开发内置默认值（生产必填） | JWT 签名密钥 |
| `AUTH_TOKEN_TTL_MS` | `86400000` | 登录会话有效期（毫秒，默认 24 小时） |
| `SUB_TOKEN` | 自动生成并持久化 | 客户端只读订阅令牌；留空时首次启动自动生成并持久化到当前存储驱动 |
| `TRUST_PROXY` | `false` | 处于 Nginx 等反向代理后方时设为 `true`，以正确识别客户端 IP |
| `ALLOWED_ORIGINS` | 开发允许 `5173`，生产留空 | 允许跨域访问的 CORS 来源（多个用英文逗号分隔，同源部署留空即可） |
| `UPLOAD_MAX_FILE_SIZE_MB` | `5` | 配置文件上传大小上限（MB） |
| `YAML_WORKER_POOL_SIZE` | 自动按 CPU 核数分配 | 后端 YAML 解析 Worker 线程数 |
| `YAML_TASK_TIMEOUT_MS` | `15000` | 单次 YAML 解析/序列化超时时间（毫秒） |
| `YAML_MAX_ALIAS_COUNT` | `200` | 单文件允许的最大 YAML 别名引用数 |
| `MIHOMO_CONTROLLER_URL` | 空 | 可选默认 Mihomo 控制接口地址（如 `http://mihomo:9090`），也可在 Web 界面随时配置 |
| `MIHOMO_CONTROLLER_SECRET` | 空 | 可选 Mihomo 控制接口 `secret` 密钥 |
| `MIHOMO_CONFIG_DIR` | `/root/.config/mihomo` | 共享卷模式下 Mihomo 容器内的配置文件所在目录 |
| `MIHOMO_RELOAD_MODE` | `path` | 热重载模式：`path`（同机共享目录路径重载）或 `payload`（跨机 HTTP 内容推送） |
| `MIHOMO_AUTO_RELOAD` | `false` | 是否在每次保存 Mihomo 配置后自动触发热重载（`true/false`） |
| `STORAGE_DRIVER` | `file` | 存储驱动：`file`（本地文件）、`mysql`（MySQL/MariaDB/TiDB）或 `postgres`（PostgreSQL，兼容 `postgresql` / `pg` / `pq` 别名） |
| `DB_MIRROR_LOCAL_FILES` | `true` | 数据库模式下是否同步镜像写入本地 `configs/` 与 `rules/`（供同机 Mihomo 共享卷直读；无状态云平台可设为 `false`） |
| `DB_BACKUP_MAX_KEEP` | `100` | 数据库 `cs_backups` 表最多保留的历史版本快照条数 |
| `MYSQL_URL` | 空 | MySQL 完整连接 URI（优先于分项参数，适合 TiDB Serverless / 云数据库） |
| `MYSQL_HOST` / `MYSQL_PORT` | `127.0.0.1` / `3306` | MySQL 主机与端口（当 `MYSQL_URL` 为空时生效） |
| `MYSQL_DATABASE` | `clash_studio` | MySQL 数据库名 |
| `MYSQL_USER` / `MYSQL_PASSWORD` | `root` / 空 | MySQL 用户名与密码 |
| `MYSQL_SSL` | `false` | 是否启用 MySQL TLS/SSL 加密连接 |
| `POSTGRES_URL` / `DATABASE_URL` | 空 | PostgreSQL 完整连接 URI（优先于分项参数，适合 Neon / Supabase / Railway / Render） |
| `POSTGRES_HOST` / `POSTGRES_PORT` | `127.0.0.1` / `5432` | PostgreSQL 主机与端口（当 `POSTGRES_URL` 为空时生效） |
| `POSTGRES_DATABASE` | `clash_studio` | PostgreSQL 数据库名 |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | `clash_studio` / 空 | PostgreSQL 用户名与密码 |
| `POSTGRES_SSL` | `false` | 是否启用 PostgreSQL TLS/SSL 加密连接 |
| `WEBDAV_URL` | 空 | 可选默认 WebDAV 备份地址（也可在 Web 界面「备份与存储」中动态配置） |
| `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` | 空 | 可选默认 WebDAV 用户名与应用密码 |
| `WEBDAV_REMOTE_DIR` | `/clash-studio-backups` | WebDAV 远端快照存储目录 |
| `WEBDAV_AUTO_BACKUP` | `false` | 是否开启定时自动 WebDAV 备份（`true/false`） |
| `WEBDAV_INTERVAL_HOURS` / `WEBDAV_MAX_KEEP` | `24` / `15` | 自动备份间隔（小时）与云端最多保留快照份数 |

---

## 目录结构

```text
clash-studio/
├─ backend/                     # Express API 服务与 Worker 线程池
│  ├─ controllers/              # 认证、文件、配置校验、模板、存储迁移与 WebDAV 控制器
│  ├─ middleware/               # JWT/Cookie 鉴权、参数校验与统一错误处理
│  ├─ routes/                   # 管理接口路由与公开订阅分发路由
│  ├─ services/                 # YAML 池、多存储适配器 (File/MySQL/PG)、跨库迁移、WebDAV、模板与订阅服务
│  ├─ validators/               # Joi Schema 与多内核配置结构校验器
│  ├─ vendor/                   # 多协议节点分享链接解析与转换内核
│  └─ test/                     # 自动化单元与集成测试套件
├─ frontend/                    # Vue 3 + TypeScript 前端应用
│  └─ src/
│     ├─ views/                 # 配置工作台、双模编辑器、模板中心、规则集管理、备份与数据库迁移页
│     ├─ components/            # 各模块表单、虚拟节点表、批量导入器与源码编辑器
│     ├─ stores/                # Pinia 状态管理
│     └─ workers/               # 前端 YAML Web Worker
├─ templates/                   # 内置 Mihomo / sing-box / dae / honk 配置模板与工具脚本
├─ rules/                       # 本地托管分流规则集 (.list / .json / .yaml)
├─ configs/                     # 配置文件存储目录 (.yaml / .yml / .json / .dae)
├─ .backups/                    # 本地历史备份目录
├─ .data/                       # 本地运行时持久化数据
├─ docs/                        # 中英文进阶部署教程（Mihomo Docker 联动指南、数据库与 WebDAV 指南）
├─ docker-compose.yml           # 统一 Docker Compose 编排文件（支持 mihomo / mysql / postgres Profiles 自由组合）
└─ README.en.md                 # 英文版完整项目文档 (English Documentation)
```

---

## API 概览

### 客户端订阅与规则托管（通过 `Sub Token` 校验，无需后台登录态）

- `GET /api/sub/:token/config/:filename` — 客户端订阅拉取配置文件（支持 `?download=1` 触发附件下载）
- `GET /api/sub/:token/rules/:filename` — 客户端拉取托管规则集文件

### 工作台管理接口（开启 `AUTH_ENABLED=true` 时需鉴权）

- **认证管理**：`GET /api/auth/status`、`POST /api/auth/login`、`GET /api/auth/verify`、`POST /api/auth/logout`
- **配置文件**：`GET /api/files/list`、`GET /api/files/read/:filename`、`POST /api/files/save`、`POST /api/files/save-raw`、`POST /api/files/upload`、`DELETE /api/files/:filename`
- **解析与校验**：`POST /api/config/parse`、`POST /api/config/validate`、`POST /api/config/validate-raw`
- **模板与工具箱**：`GET /api/studio/templates`、`GET /api/studio/templates/:templateId`、`POST /api/studio/templates/render`、`GET /api/studio/smart-toolkit`、`GET /api/studio/smart-toolkit/:name`
- **节点转换与订阅拉取**：`POST /api/studio/converter/parse-links`、`POST /api/studio/converter/parse-payload`、`POST /api/studio/converter/fetch-sub`
- **规则集与订阅令牌**：`GET /api/studio/rulesets`、`GET /api/studio/rulesets/:filename`、`POST /api/studio/rulesets/save`、`DELETE /api/studio/rulesets/:filename`、`GET /api/studio/sub-token`、`POST /api/studio/sub-token/rotate`
- **Mihomo 热重载联动**：`GET /api/studio/mihomo/settings`、`POST /api/studio/mihomo/settings`、`POST /api/studio/mihomo/test`、`POST /api/studio/mihomo/reload`
- **多存储引擎、跨库双向迁移与离线快照**：`GET /api/studio/storage/status`、`POST /api/studio/storage/sync-mirror`、`POST /api/studio/storage/test-connection`、`POST /api/studio/storage/migrate`、`GET /api/studio/storage/export`、`POST /api/studio/storage/restore`
- **WebDAV 云端备份恢复**：`GET /api/studio/webdav/settings`、`POST /api/studio/webdav/settings`、`POST /api/studio/webdav/test`、`GET /api/studio/webdav/snapshots`、`POST /api/studio/webdav/backup`、`POST /api/studio/webdav/restore`、`GET /api/studio/webdav/snapshots/:filename`、`DELETE /api/studio/webdav/snapshots/:filename`

---

## 开发与测试

```bash
# 前端 TypeScript 类型检查
cd frontend
npm run type-check

# 后端自动化测试
cd ../backend
npm test
```

---

## License

MIT
