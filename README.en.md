# Clash Studio

**[简体中文](README.md)** | **English**

An all-in-one multi-core proxy configuration workspace integrating **visual & raw dual-mode editing**, **multi-protocol node conversion**, **multi-core template injection**, **online ruleset management**, **pluggable MySQL / PostgreSQL persistence with bidirectional database migration**, and **token-authenticated client subscription hosting** — built for **Mihomo (Clash Meta)**, **sing-box**, **dae**, and **honk**.

---

## Key Features

- **Mihomo Visual & Raw Dual-Mode Editor**
  - Structured form-based editing across General, Network, TUN, DNS, Sniffer, `proxy-providers`, `proxies`, `proxy-groups`, `rule-providers`, and `rules`.
  - Full support for modern Mihomo capabilities: `smart` intelligent weight groups (including LightGBM & sticky-session options), `include-all` node aggregation, `use` provider bindings, and quick regional regex filter presets (HK / JP / SG / US).
  - Switch seamlessly between **Visual Form Mode** and **Raw Source Mode**; raw mode preserves comments and YAML anchors (with full YAML 1.1 `<<` merge key resolution).
- **Multi-Core Template Center & One-Click Node Injection**
  - Ships with **17 production-ready routing templates** across **Mihomo**, **sing-box (1.12 – 1.14)**, **dae**, and **honk**, covering desktop, mobile, Linux transparent gateways, DNS leak protection, and proxy chaining.
  - Inject subscription URLs or raw share links into any template in one click: for `sing-box` templates, nodes are automatically converted into native `outbounds` and assigned into regional strategy groups without requiring external conversion services.
  - Built-in **Mihomo Smart Training Toolkit** to inspect and export LightGBM weight model (`Model.bin`) training scripts.
- **Multi-Protocol Share-Link & Remote Subscription Parser**
  - Zero-latency client-side parsing for 8 share-link protocols: `vless`, `vmess`, `ss`, `ssr`, `trojan`, `hysteria`, `hysteria2` (`hy2`), and `tuic`.
  - SSRF-protected remote subscription fetching that auto-detects share links, Base64 payloads, and Clash/Mihomo YAML while parsing `subscription-userinfo` traffic quota and expiration headers.
- **Online Ruleset Management & Client Subscription Hosting**
  - Create, edit, and validate `.list`, `.json` (sing-box SRS source), and `.yaml` rulesets online with one-click config snippet generation.
  - Dedicated read-only `Sub Token` (decoupled from admin login credentials and rotatable online) allowing clients to subscribe directly to hosted configs and rulesets over HTTP.
- **Native Mihomo Docker / External Controller Hot Reload**
  - Connects directly to Mihomo's `external-controller` API, supporting both **Shared Volume Path Reload (`path`)** for co-located Docker containers and **Remote HTTP Payload Push (`payload`)** across machines — automatically hot-reloading Mihomo on every save.
- **Pluggable File / MySQL / PostgreSQL Storage, Bidirectional Migration & WebDAV Backup**
  - Supports `STORAGE_DRIVER=file | mysql | postgres` (aliases `postgresql`, `pg`, `pq` also accepted): database drivers initialize schemas automatically on first boot and store configs, rulesets, version history, and settings in SQL — with optional local directory write-through mirroring (`DB_MIRROR_LOCAL_FILES=true`) for co-located Mihomo shared Docker volumes, or pure diskless mode for stateless PaaS clouds and Serverless DBs (TiDB Serverless, Neon, Supabase, RDS).
  - **Live Bidirectional MySQL ⇄ PostgreSQL Migration**: test source/target database connections directly in the Web UI and migrate all configs, rulesets, historical backups, and client `Sub Token` settings losslessly between MySQL, PostgreSQL, and local files with zero client subscription downtime.
  - Native RFC 4918 WebDAV client (compatible with Nextcloud, ownCloud, Alist/OpenList, Synology NAS, Jianguoyun, etc.) featuring manual backup/restore, scheduled periodic sync, automatic snapshot retention (`maxKeep`) pruning, and offline JSON workspace bundle export/import.
- **High Performance & Production Hardening**
  - Virtual-scrolling node/rule tables and Web Worker YAML serialization on the frontend; `worker_threads` worker pool with task timeouts, auto-recovery, and YAML alias bomb protection on the backend.
  - Automatic historical version backups before overwriting or deleting any config or ruleset.
  - Optional authentication (HS256 JWT + HttpOnly Cookie), constant-time credential verification, IP login rate-limiting, and refusal to boot in production with weak default credentials.

---

## Tech Stack

- **Frontend**: Vue 3, TypeScript, Vite, Element Plus, Pinia, Vue Router, `vue-virtual-scroller`
- **Backend**: Node.js (ESM), Express, Joi, `js-yaml`, `mysql2`, `pg` (node-postgres), Native WebDAV Client, `worker_threads`, Pino, `lru-cache`
- **Deployment & Testing**: Multi-stage Docker builds, Docker Compose (Standalone / Nginx / Mihomo / MySQL / PostgreSQL), Node.js Test Runner + Supertest

---

## Quick Start

### Option 1: Local Development (Hot Reload)

Prerequisites: Node.js 18+

```bash
# Install root, backend, and frontend dependencies
npm install
cd backend && npm install
cd ../frontend && npm install
cd ..

# Start backend API (3000) and frontend dev server (5173) concurrently
npm run dev
```

- Frontend Dev URL: http://localhost:5173
- Backend API URL: http://localhost:3000

> On Windows, you can also run `start.bat` directly.

### Option 2: Local Production Build (Single-Port Static Hosting)

```bash
# Build frontend assets and sync to backend/public
npm run build

# Start production server
npm start
```

Open: http://localhost:3000

### Option 3: Single Docker Container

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

### Option 4: Unified Docker Compose (Profiles for Standalone / Mihomo / MySQL / PostgreSQL)

Clash Studio uses a single unified [`docker-compose.yml`](docker-compose.yml) powered by **Docker Compose Profiles**, allowing you to run standalone or freely combine `mihomo`, `mysql`, and `postgres` services:

```bash
# 1. Copy .env.example and set AUTH_USERNAME / AUTH_PASSWORD / AUTH_JWT_SECRET
cp .env.example .env

# Case A: Standalone Clash Studio (default local file mode; multi-stage build requires no host Node.js)
docker compose up -d --build

# Case B: Clash Studio + Co-located Mihomo container with shared volume & hot-reload
# (Set MIHOMO_CONTROLLER_URL=http://mihomo:9090 and MIHOMO_AUTO_RELOAD=true in .env)
docker compose --profile mihomo up -d --build

# Case C: Clash Studio + MySQL 8.4 database persistence
# (Set STORAGE_DRIVER=mysql and MYSQL_PASSWORD in .env)
docker compose --profile mysql up -d --build

# Case D: Clash Studio + PostgreSQL 16 database persistence
# (Set STORAGE_DRIVER=postgres and POSTGRES_PASSWORD in .env)
docker compose --profile postgres up -d --build

# Case E: Combine multiple profiles freely (e.g. Mihomo + PostgreSQL 16 all-in-one!)
docker compose --profile mihomo --profile postgres up -d --build
```

> **Tip**: You can also set `COMPOSE_PROFILES=mihomo,postgres` (or your desired profile list) directly in `.env`, after which plain `docker compose up -d` and `docker compose down` manage your chosen stack automatically.
>
> - For shared-volume co-deployment, cross-server HTTP payload hot-reload, and Linux TUN gateway setup, read the **[Mihomo Docker Deployment & Hot-Reload Guide](docs/mihomo-docker-guide.en.md)**.
> - For MySQL & PostgreSQL persistence, serverless cloud DB setup, **live MySQL ⇄ PostgreSQL bidirectional migration**, and automated WebDAV backups, read the **[Database Deployment (MySQL / PostgreSQL), Migration & WebDAV Backup Guide](docs/storage-and-webdav-guide.en.md)**.

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `COMPOSE_PROFILES` | Empty | Optional Docker Compose profiles activated automatically (`mihomo`, `mysql`, `postgres`, comma-separated, e.g. `mihomo,postgres`) |
| `CONFIGS_DIR` | `./configs` | Host config directory bind-mounted by Docker Compose (shared with the `mihomo` profile container) |
| `PORT` | `3000` | HTTP listening port (host-mapped port in Docker Compose) |
| `AUTH_ENABLED` | `false` (`true` in Compose) | Enable admin authentication |
| `AUTH_USERNAME` | `admin` (required in prod) | Admin login username (default `admin/admin` is rejected in production when auth is enabled) |
| `AUTH_PASSWORD` | `admin` (required in prod) | Admin login password |
| `AUTH_JWT_SECRET` | Dev fallback (required in prod) | HS256 JWT signing secret |
| `AUTH_TOKEN_TTL_MS` | `86400000` | Session expiration time in milliseconds (default: 24h) |
| `SUB_TOKEN` | Auto-generated & persisted | Read-only client subscription token; auto-generated and saved in the active storage engine if left empty |
| `TRUST_PROXY` | `false` | Set `true` behind reverse proxies (Nginx / Cloudflare / Traefik) for accurate client IP detection |
| `ALLOWED_ORIGINS` | `5173` in dev, empty in prod | Comma-separated allowed CORS origins (leave empty for same-origin deployments) |
| `UPLOAD_MAX_FILE_SIZE_MB` | `5` | Maximum config upload file size in MB |
| `YAML_WORKER_POOL_SIZE` | Auto (based on CPU cores) | Number of backend YAML worker threads |
| `YAML_TASK_TIMEOUT_MS` | `15000` | Per-task YAML parse/serialize timeout in milliseconds |
| `YAML_MAX_ALIAS_COUNT` | `200` | Maximum YAML alias expansions allowed per document |
| `MIHOMO_CONTROLLER_URL` | Empty | Optional default Mihomo External Controller URL (e.g. `http://mihomo:9090`), editable anytime in Web UI |
| `MIHOMO_CONTROLLER_SECRET` | Empty | Optional Mihomo External Controller `secret` |
| `MIHOMO_CONFIG_DIR` | `/root/.config/mihomo` | Config directory path inside the Mihomo container (used in `path` reload mode) |
| `MIHOMO_RELOAD_MODE` | `path` | Hot-reload mode: `path` (shared volume path reload) or `payload` (remote HTTP content push) |
| `MIHOMO_AUTO_RELOAD` | `false` | Automatically trigger Mihomo hot-reload whenever a Mihomo config is saved (`true`/`false`) |
| `STORAGE_DRIVER` | `file` | Storage backend: `file` (local filesystem), `mysql` (MySQL/MariaDB/TiDB), or `postgres` (PostgreSQL; aliases `postgresql` / `pg` / `pq`) |
| `DB_MIRROR_LOCAL_FILES` | `true` | Mirror database writes to local `configs/` and `rules/` for co-located Mihomo shared volumes (`false` for pure diskless cloud) |
| `DB_BACKUP_MAX_KEEP` | `100` | Maximum number of historical version rows retained in `cs_backups` |
| `MYSQL_URL` | Empty | Full MySQL connection URI (takes precedence over discrete `MYSQL_*` fields) |
| `MYSQL_HOST` / `MYSQL_PORT` | `127.0.0.1` / `3306` | MySQL host and port (used when `MYSQL_URL` is empty) |
| `MYSQL_DATABASE` | `clash_studio` | MySQL database name |
| `MYSQL_USER` / `MYSQL_PASSWORD` | `root` / Empty | MySQL username and password |
| `MYSQL_SSL` | `false` | Enable TLS/SSL for MySQL connections |
| `POSTGRES_URL` / `DATABASE_URL` | Empty | Full PostgreSQL connection URI (takes precedence over discrete `POSTGRES_*` fields) |
| `POSTGRES_HOST` / `POSTGRES_PORT` | `127.0.0.1` / `5432` | PostgreSQL host and port (used when `POSTGRES_URL` and `DATABASE_URL` are empty) |
| `POSTGRES_DATABASE` | `clash_studio` | PostgreSQL database name |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | `clash_studio` / Empty | PostgreSQL username and password |
| `POSTGRES_SSL` | `false` | Enable TLS/SSL for PostgreSQL connections |
| `WEBDAV_URL` | Empty | Optional default WebDAV server URL (also configurable anytime in Web UI) |
| `WEBDAV_USERNAME` / `WEBDAV_PASSWORD` | Empty | Optional default WebDAV username and app password |
| `WEBDAV_REMOTE_DIR` | `/clash-studio-backups` | Remote directory on WebDAV server for backup snapshots |
| `WEBDAV_AUTO_BACKUP` | `false` | Enable scheduled periodic WebDAV backups (`true`/`false`) |
| `WEBDAV_INTERVAL_HOURS` / `WEBDAV_MAX_KEEP` | `24` / `15` | Auto-backup interval (hours) and maximum cloud snapshots retained |

---

## Project Structure

```text
clash-studio/
├─ backend/                     # Express API server & Worker thread pool
│  ├─ controllers/              # Auth, files, validation, templates, DB migration & WebDAV controllers
│  ├─ middleware/               # JWT/Cookie auth, Joi request validation & error handling
│  ├─ routes/                   # Admin API routes & public subscription delivery routes
│  ├─ services/                 # YAML pool, File/MySQL/PG adapters, cross-DB migration, WebDAV & templates
│  ├─ validators/               # Joi schemas & multi-core structural config validators
│  ├─ vendor/                   # Isomorphic 8-protocol proxy link parser & converter core
│  └─ test/                     # Automated unit & integration test suites
├─ frontend/                    # Vue 3 + TypeScript SPA
│  └─ src/
│     ├─ views/                 # Workspace, Dual-Mode Editor, Template Center, Rulesets, Backup & Migration
│     ├─ components/            # Section forms, virtualized node tables, batch importer & raw code editor
│     ├─ stores/                # Pinia state management
│     └─ workers/               # Frontend YAML Web Worker
├─ templates/                   # Built-in Mihomo / sing-box / dae / honk templates & Smart LightGBM scripts
├─ rules/                       # Hosted routing rulesets (.list / .json / .yaml)
├─ configs/                     # Config file directory (.yaml / .yml / .json / .dae)
├─ .backups/                    # Local historical version backups
├─ .data/                       # Local runtime settings store
├─ docs/                        # Bilingual deployment guides (Mihomo Docker, MySQL/PostgreSQL & WebDAV)
├─ docker-compose.yml           # Unified Docker Compose stack (supports mihomo / mysql / postgres profiles)
└─ README.md                    # Chinese documentation (简体中文文档)
```

---

## API Overview

### Client Subscription & Ruleset Delivery (`Sub Token` authenticated, no admin session required)

- `GET /api/sub/:token/config/:filename` — Fetch raw config file for proxy clients (`?download=1` forces attachment download)
- `GET /api/sub/:token/rules/:filename` — Fetch hosted ruleset file

### Admin Workspace Endpoints (requires authentication when `AUTH_ENABLED=true`)

- **Authentication**: `GET /api/auth/status`, `POST /api/auth/login`, `GET /api/auth/verify`, `POST /api/auth/logout`
- **Config Files**: `GET /api/files/list`, `GET /api/files/read/:filename`, `POST /api/files/save`, `POST /api/files/save-raw`, `POST /api/files/upload`, `DELETE /api/files/:filename`
- **Parsing & Validation**: `POST /api/config/parse`, `POST /api/config/validate`, `POST /api/config/validate-raw`
- **Templates & Smart Toolkit**: `GET /api/studio/templates`, `GET /api/studio/templates/:templateId`, `POST /api/studio/templates/render`, `GET /api/studio/smart-toolkit`, `GET /api/studio/smart-toolkit/:name`
- **Converter & Subscription Fetcher**: `POST /api/studio/converter/parse-links`, `POST /api/studio/converter/parse-payload`, `POST /api/studio/converter/fetch-sub`
- **Rulesets & Sub Token**: `GET /api/studio/rulesets`, `GET /api/studio/rulesets/:filename`, `POST /api/studio/rulesets/save`, `DELETE /api/studio/rulesets/:filename`, `GET /api/studio/sub-token`, `POST /api/studio/sub-token/rotate`
- **Mihomo Hot Reload**: `GET /api/studio/mihomo/settings`, `POST /api/studio/mihomo/settings`, `POST /api/studio/mihomo/test`, `POST /api/studio/mihomo/reload`
- **Storage Engine, Live DB Migration & Local Snapshots**: `GET /api/studio/storage/status`, `POST /api/studio/storage/sync-mirror`, `POST /api/studio/storage/test-connection`, `POST /api/studio/storage/migrate`, `GET /api/studio/storage/export`, `POST /api/studio/storage/restore`
- **WebDAV Cloud Backup & Restore**: `GET /api/studio/webdav/settings`, `POST /api/studio/webdav/settings`, `POST /api/studio/webdav/test`, `GET /api/studio/webdav/snapshots`, `POST /api/studio/webdav/backup`, `POST /api/studio/webdav/restore`, `GET /api/studio/webdav/snapshots/:filename`, `DELETE /api/studio/webdav/snapshots/:filename`

---

## Development & Testing

```bash
# Frontend TypeScript type-checking
cd frontend
npm run type-check

# Backend unit & integration test suite
cd ../backend
npm test
```

---

## License

MIT
