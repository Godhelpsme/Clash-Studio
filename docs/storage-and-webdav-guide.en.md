# Clash Studio Database Deployment (MySQL / PostgreSQL), Bidirectional Migration & WebDAV Cloud Backup Guide

**[简体中文](storage-and-webdav-guide.md)** | **English**

Clash Studio features a **pluggable triple-driver storage architecture** (`file` local filesystem / `mysql` database / `postgres` database), a **live bidirectional MySQL ⇄ PostgreSQL migration engine**, a native **RFC 4918 WebDAV cloud snapshot client**, and **portable offline JSON workspace bundles** — equally suited for lightweight NAS/home-router setups and stateless cloud container platforms (ClawCloud, Zeabur, Railway, Render, Fly.io, Kubernetes).

---

## 1. Storage Engine Comparison (`file` vs `mysql` vs `postgres`)

| Dimension | `STORAGE_DRIVER=file` (Default) | `STORAGE_DRIVER=mysql` | `STORAGE_DRIVER=postgres` (Aliases: `pg` / `pq` / `postgresql`) |
| :--- | :--- | :--- | :--- |
| **Best For** | Local servers, VPS, NAS with bind-mounted Docker volumes | Self-hosted MySQL 8.0+ / MariaDB / Cloud RDS / TiDB Serverless | Self-hosted PostgreSQL 14–17 / Neon / Supabase / Railway / Render PG |
| **Storage Layout** | `configs/`, `rules/`, `.backups/`, `.data/` directories | 4 auto-created `utf8mb4` tables: `cs_configs`, `cs_rulesets`, `cs_backups`, `cs_settings` | 4 auto-created native PG tables (`TIMESTAMPTZ` + `BIGSERIAL`): `cs_configs`, `cs_rulesets`, `cs_backups`, `cs_settings` |
| **Bootstrap Setup** | Zero external dependencies | Auto-creates schema & imports default ruleset seeds on first boot | Auto-creates schema & imports default ruleset seeds on first boot |
| **Mihomo Shared-Volume Compatibility** | Native shared directory | `DB_MIRROR_LOCAL_FILES=true` (default) mirrors DB writes onto local disk | `DB_MIRROR_LOCAL_FILES=true` (default) mirrors DB writes onto local disk |

---

## 2. MySQL Persistent Deployment

### Option A: One-Command Docker Compose (`mysql` Profile)

The unified [`docker-compose.yml`](../docker-compose.yml) at the repository root includes a health-checked MySQL 8.4 profile:

```bash
cp .env.example .env

# Edit .env and configure:
# COMPOSE_PROFILES=mysql
# STORAGE_DRIVER=mysql
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-random-32-char-secret
# MYSQL_PASSWORD=YourStrongMysqlPassword123!
# MYSQL_ROOT_PASSWORD=YourMysqlRootPassword123!

# Launch MySQL 8.4 + Clash Studio (add `--profile mihomo` or `COMPOSE_PROFILES=mihomo,mysql` to co-run Mihomo too)
docker compose --profile mysql up -d --build
```

### Option B: Stateless Cloud Container + Managed MySQL / TiDB Serverless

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

## 3. PostgreSQL Persistent Deployment

Set `STORAGE_DRIVER=postgres` (`postgresql`, `pg`, and `pq` are also recognized automatically) to run Clash Studio on PostgreSQL.

### Option A: One-Command Docker Compose (`postgres` Profile)

The unified [`docker-compose.yml`](../docker-compose.yml) at the repository root includes a health-checked `postgres:16-alpine` profile with a persistent volume:

```bash
cp .env.example .env

# Edit .env and configure:
# COMPOSE_PROFILES=postgres
# STORAGE_DRIVER=postgres
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-random-32-char-secret
# POSTGRES_PASSWORD=YourStrongPostgresPassword123!

docker compose --profile postgres up -d --build
```

Once running, open `http://<server-ip>:3000` and navigate to **Backup & Storage** (`备份与存储`) in the top navbar to verify the **`PostgreSQL Driver | Healthy`** status badge and server version.

> To run `metacubex/mihomo` in the same Compose stack alongside PostgreSQL, simply combine both profiles: `docker compose --profile mihomo --profile postgres up -d --build` (or set `COMPOSE_PROFILES=mihomo,postgres` in `.env`) — `DB_MIRROR_LOCAL_FILES=true` keeps `./configs` mirrored automatically for Mihomo.

### Option B: Stateless Cloud Container + Serverless PostgreSQL (Neon / Supabase / Railway)

```env
NODE_ENV=production
AUTH_ENABLED=true
AUTH_USERNAME=admin_user
AUTH_PASSWORD=YourStrongPassword123!
AUTH_JWT_SECRET=replace-with-random-32-char-secret

STORAGE_DRIVER=postgres
# Supports either POSTGRES_URL or platform-injected DATABASE_URL
POSTGRES_URL=postgresql://neondb_owner:password@ep-cool-sky.ap-southeast-1.aws.neon.tech/clash_studio?sslmode=require
DB_MIRROR_LOCAL_FILES=false
```

---

## 4. Live Bidirectional Migration (MySQL ⇄ PostgreSQL ⇄ Local Files)

Whether you are migrating **from MySQL to PostgreSQL**, **from PostgreSQL back to MySQL**, or **importing a local `file` deployment into a cloud database**, Clash Studio's built-in migration engine handles cross-dialect SQL translation and schema creation automatically without manual SQL dumps.

### What Gets Migrated

1. **All Multi-Core Configs (`cs_configs`)**: Preserves filenames, inferred core types, full raw contents, byte sizes, and modification timestamps.
2. **All Custom Rulesets (`cs_rulesets`)**: Preserves `.list` / `.json` / `.yaml` payloads and rule counts.
3. **Historical Version Backups (`cs_backups`, optional toggle)**: Preserves version history across MySQL and PostgreSQL.
4. **System Settings & Client Subscription Token (`cs_settings`, optional toggle)**: Preserves Mihomo controller settings, AES-256-GCM encrypted WebDAV credentials, and your read-only `Sub Token` — **so existing client subscription URLs (`/api/sub/<SubToken>/...`) continue working without changing a single link after switching databases!**

### Step-by-Step Migration in the Web UI

1. Sign in to Clash Studio, open **Backup & Storage**, and locate the **Live Bidirectional Database Migration (MySQL ⇄ PostgreSQL / Local)** card.
2. Click one of the quick direction presets in the card header:
   - **Active Engine → PostgreSQL** (when currently running on MySQL or File and migrating to PostgreSQL)
   - **Active Engine → MySQL** (when currently running on PostgreSQL or File and migrating to MySQL)
   - **MySQL → PostgreSQL** or **PostgreSQL → MySQL** (to migrate directly between two external database instances), or click **⇄ Swap Direction** at any time.
3. Enter the connection details for your external database (either **Host / Port / User / Password** or a full **`mysql://` / `postgresql://` URI**; check **Enable SSL** for cloud databases).
4. Click **Test Target Connection** (and **Test Source Connection**):
   - Clash Studio verifies connectivity, displays the database engine version (e.g., `PostgreSQL 16.4` or `MySQL 8.4.3`), and reports current row counts. If the target database is brand new with no tables yet, Clash Studio will create the schema automatically during migration.
5. Choose a migration strategy:
   - **Merge / Upsert (`Merge`)**: Keeps any extra files already in the target while updating matching configs, rulesets, and settings from the source and deduplicating backups by name.
   - **Clean Mirror (`Overwrite`)**: Clears target tables first and writes an exact 1:1 mirror of the source database (recommended for clean database cutovers).
6. Click **Migrate Now**. Once the completion summary appears, simply update your container's `STORAGE_DRIVER=postgres` (or `mysql`) environment variable and restart to complete the cutover!

---

## 5. Automated WebDAV Cloud Backup & One-Click Restore

Regardless of whether Clash Studio is running on `file`, `mysql`, or `postgres`, you can back up your entire workspace to any WebDAV-compatible cloud drive and **restore snapshots across different storage drivers**.

### Common WebDAV Server URLs

| Provider / Service | Example WebDAV `url` | Authentication Notes |
| :--- | :--- | :--- |
| **Nextcloud / ownCloud** | `https://<domain>/remote.php/dav/files/<username>` | Generate an App Password under Personal -> Security if 2FA is enabled |
| **Alist / OpenList** | `http://<alist-host>:5244/dav` | Use an Alist user account granted WebDAV read/write permissions |
| **Synology NAS** | `https://<nas-host>:5006` (or HTTP `5005`) | Enable WebDAV Server in Package Center with read/write folder permissions |
| **Jianguoyun (Nutstore)** | `https://dav.jianguoyun.com/dav` | Must generate a third-party **App Password** under Account Security settings |

### Configuring WebDAV in the Web UI

1. In **Backup & Storage -> WebDAV Cloud Backup & Scheduled Sync**, enter your WebDAV URL, remote directory (defaults to `/clash-studio-backups`, auto-created via `MKCOL` if missing), username, and app password (encrypted at rest using AES-256-GCM; plaintext is never returned by APIs).
2. Click **Test WebDAV Connection**. Once verified:
   - Enable **Scheduled Auto-Backup**, configure the **Interval (Hours)** and **Max Snapshots Retained** (`maxKeep`, older snapshots are pruned automatically after each backup), and click **Save Settings**.
   - Click **Backup to WebDAV Now** to trigger an immediate snapshot upload.
3. In the **WebDAV Cloud Snapshots** table below, click **Restore**, **Download**, or **Delete** on any historical snapshot at any time.

---

## 6. Offline JSON Workspace Export & Import (Air-Gapped Migration)

If your source MySQL server and target PostgreSQL server are on isolated networks without direct TCP connectivity between them:
1. On the source instance, open **Backup & Storage** and click **Export Offline Bundle (.json)**.
2. On the target instance, click **Import Offline Bundle** and select the downloaded `.json` file to restore all configs, custom rulesets, and controller settings into the new database engine.
