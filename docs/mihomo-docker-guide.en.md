# Clash Studio + Mihomo Docker Deployment & Hot-Reload Guide

**[简体中文](mihomo-docker-guide.md)** | **English**

Clash Studio features native integration with `metacubex/mihomo`'s **External Controller** API, allowing you to edit, generate, or switch configuration files in the Web UI and **hot-reload your running Mihomo container instantaneously** without restarting containers via SSH.

This guide covers three common deployment architectures:

1. **Co-located Docker Compose Stack (Recommended)**: Shared configuration volume + internal Docker bridge network hot-reload.
2. **Standalone / Remote Mihomo Integration**: Zero shared filesystem required, using HTTP `payload` push or `Sub Token` subscription URLs.
3. **Linux Transparent Gateway / Side-Router (`network_mode: host` + TUN Mode)**.

---

## 1. Option A: Co-located Docker Compose Stack (Recommended)

The unified [`docker-compose.yml`](../docker-compose.yml) at the repository root includes a built-in `mihomo` profile that mounts both Clash Studio's `/app/configs` and Mihomo's `/root/.config/mihomo` to `${CONFIGS_DIR:-./configs}` on the host (and can also be combined freely with `--profile mysql` or `--profile postgres`).

### Step 1: Prepare `.env` and Initial Configuration Directory

```bash
# 1. Copy the environment template and configure your settings
cp .env.example .env

# Edit .env and make sure these variables are set:
# COMPOSE_PROFILES=mihomo
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-a-random-32-char-secret
# MIHOMO_CONTROLLER_URL=http://mihomo:9090
# MIHOMO_AUTO_RELOAD=true

# 2. Ensure ./configs contains a minimal bootstrap config.yaml for Mihomo's initial boot
mkdir -p configs
cat > configs/config.yaml << 'EOF'
mixed-port: 7890
allow-lan: true
bind-address: "*"
mode: rule
log-level: info
external-controller: 0.0.0.0:9090
secret: ""
tun:
  enable: false
proxies: []
proxy-groups: []
rules:
  - MATCH,DIRECT
EOF
```

> **Tip**: If you set an API secret in Mihomo (`secret: "my_secret"`), set `MIHOMO_CONTROLLER_SECRET=my_secret` in `.env` as well (or configure it anytime via the **Mihomo Link** dialog in Clash Studio's top navbar).

### Step 2: Launch Both Containers

```bash
# Or simply `docker compose up -d --build` if COMPOSE_PROFILES=mihomo is set in .env
docker compose --profile mihomo up -d --build
```

Once running:
- **Clash Studio Web UI**: `http://<server-ip>:3000`
- **Mihomo Mixed Proxy Port**: `<server-ip>:7890` (HTTP / SOCKS5)
- **Mihomo External Controller API**: `http://<server-ip>:9090`

### Step 3: Generate Configurations & Auto Hot-Reload

1. Sign in to Clash Studio, open **Multi-Core Template Center**, and pick any **Mihomo template** (such as *Mihomo Universal Routing* or *Mihomo Smart Weight*).
2. Click **Inject & Generate Config**:
   - Set **Save Filename** to `config.yaml` (to overwrite the default active file) or any custom name like `mihomo-pro.yaml` (shared-volume mode can hot-switch Mihomo to any filename in `/root/.config/mihomo`!).
   - Enter your upstream subscription URL or paste node share links.
   - **Note**: When running Mihomo in standard Docker bridge port-mapping mode (without `NET_ADMIN` / `/dev/net/tun`), disable **Enable TUN Mode (`tun.enable`)** under the **TUN** tab, and confirm `allow-lan: true` and `external-controller: 0.0.0.0:9090` under **General**.
3. Click **Save Config**:
   - When `MIHOMO_AUTO_RELOAD=true` is enabled in `.env`, saving immediately triggers `PUT http://mihomo:9090/configs?force=true` to hot-reload Mihomo!
   - You can also click the **Hot Reload** button next to any Mihomo file in the Workspace file list to switch active profiles in milliseconds.

> **Internal Docker Ruleset Acceleration**: When both containers share `clash-studio-net` (including when combined with `--profile mysql` or `--profile postgres` with `DB_MIRROR_LOCAL_FILES=true`), you can reference hosted rulesets using `http://clash-studio:3000/api/sub/<SubToken>/rules/direct.list` for zero-latency container-to-container delivery.

---

## 2. Option B: Standalone or Cross-Server Mihomo Integration

If your Mihomo instance runs on a separate NAS, router, or remote VPS (**without a shared filesystem**), you have two ways to integrate:

### Method 1: HTTP Payload Push Hot-Reload (`payload` Mode)

1. Ensure the target Mihomo instance exposes its External Controller (e.g., `external-controller: 0.0.0.0:9090` protected by a strong `secret`) and is reachable from Clash Studio.
2. Click **Mihomo Link** in Clash Studio's top navigation bar:
   - **Controller URL**: `http://<mihomo-host-ip>:9090`
   - **API Secret**: your Mihomo `secret`
   - **Reload Mode**: select **HTTP Payload Push (Remote / No Shared Volume)**
   - Click **Test Connection** — once you see `Connected! Mihomo version: v1.19.x`, click **Save**.
3. Every save (or manual **Hot Reload** click) will now push the rendered YAML payload directly into the remote Mihomo process over HTTP.

### Method 2: Client Subscription Direct URL (`Sub Token` Mode)

Ideal for router plugins (OpenClash / Nikki) or environments where port `9090` is not exposed:
1. In Clash Studio's Workspace file list, click **Sub Link** next to your config file to copy its read-only URL: `http://<studio-host>:3000/api/sub/<SubToken>/config/my-config.yaml`.
2. Paste the URL into your router plugin or client's subscription manager for scheduled pulls.

---

## 3. Option C: Linux Transparent Gateway (`host` Network + TUN Mode)

To run Mihomo Docker as a Linux transparent gateway / side-router handling LAN-wide traffic (`tun.enable: true`):

1. Update the `mihomo` service in `docker-compose.yml` to grant `NET_ADMIN`, mount `/dev/net/tun`, and use `network_mode: host`:

```yaml
  mihomo:
    image: metacubex/mihomo:latest
    container_name: clash-studio-mihomo
    profiles: ["mihomo"]
    network_mode: host
    cap_add:
      - NET_ADMIN
    devices:
      - /dev/net/tun:/dev/net/tun
    volumes:
      - ${CONFIGS_DIR:-./configs}:/root/.config/mihomo
    restart: unless-stopped
```

2. Because `mihomo` is now on the host network stack rather than the Docker bridge subnet, update `MIHOMO_CONTROLLER_URL` on `clash-studio` to your host LAN IP (e.g., `http://192.168.1.2:9090`), or add `extra_hosts: ["host.docker.internal:host-gateway"]` to `clash-studio` and use `http://host.docker.internal:9090`.

---

## 4. Troubleshooting

| Symptom | Cause | Solution |
| :--- | :--- | :--- |
| Mihomo container restarts repeatedly with `operation not permitted` or missing `tun` device | `tun.enable: true` is active in config, but container lacks `NET_ADMIN` and `/dev/net/tun` | Disable `tun.enable` under the **TUN** tab for standard port proxying, or enable `NET_ADMIN` + `/dev/net/tun` per Option C |
| **Test Connection** fails with `Unable to reach Mihomo Controller` | Mihomo is listening on `127.0.0.1:9090`, blocking container/remote access | Set `external-controller: 0.0.0.0:9090` in `config.yaml` and restart the Mihomo container once |
| Hot-reload returns `401 Unauthorized` | Mismatch between `secret` in Mihomo's `config.yaml` and Clash Studio | Update the API Secret in Clash Studio's **Mihomo Link** dialog to match `config.yaml` |
| LAN devices cannot connect to proxy port `7890` | `allow-lan` is `false` or `bind-address` restricts non-loopback traffic | Enable `allow-lan: true` and set `bind-address: "*"` under **General** |
