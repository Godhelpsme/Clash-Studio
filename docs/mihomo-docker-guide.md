# Clash Studio 配合 Mihomo Docker 部署与热重载指南

**简体中文** | **[English](mihomo-docker-guide.en.md)**

Clash Studio 内置了对 `metacubex/mihomo` 外部控制接口（External Controller）的原生联动支持，能够在 Web 界面修改、生成或切换配置文件后，**一键通知 Mihomo 容器无缝热重载生效**，无需手动进终端重启容器。

本文档介绍三种主流的部署与联动方案：

1. **同机一体化编排（推荐）**：通过共享数据卷 + Docker 内部网络自动热重载。
2. **跨机器 / 独立容器远程推送**：无需共享目录，通过 HTTP `payload` 远程推送或 `Sub Token` 订阅直链拉取。
3. **Linux 透明网关 / 旁路由（Host 网络 + TUN 模式）**。

---

## 一、 方案 A：同机 Docker Compose 一体化部署（最推荐）

仓库根目录的统一编排文件 [`docker-compose.yml`](../docker-compose.yml) 内置了 `mihomo` Profile，可将 `clash-studio` 的 `/app/configs` 与 `mihomo` 的 `/root/.config/mihomo` 挂载到宿主机同一个 `${CONFIGS_DIR:-./configs}` 目录（也可与 `--profile mysql` 或 `--profile postgres` 自由组合运行）。

### 1. 准备环境变量与初始目录

```bash
# 1. 复制环境变量文件并修改配置
cp .env.example .env

# 编辑 .env，确保设置以下参数：
# COMPOSE_PROFILES=mihomo
# AUTH_USERNAME=admin_user
# AUTH_PASSWORD=YourStrongPassword123!
# AUTH_JWT_SECRET=replace-with-a-random-32-char-secret
# MIHOMO_CONTROLLER_URL=http://mihomo:9090
# MIHOMO_AUTO_RELOAD=true

# 2. 在共享的 ./configs 目录放入一份最小初始 config.yaml（避免 mihomo 首次启动缺少主配置）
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

> **提示**：如果你希望为 Mihomo 的 `9090` 控制端口设置访问密钥（`secret: "my_secret"`），请同时在 `.env` 中设置 `MIHOMO_CONTROLLER_SECRET=my_secret`，或在 Clash Studio 顶部的 **「Mihomo 联动」** 弹窗中填入该密钥。

### 2. 启动双容器服务

```bash
# 若已在 .env 设置 COMPOSE_PROFILES=mihomo，直接运行 docker compose up -d --build 即可
docker compose --profile mihomo up -d --build
```

启动完成后：
- **Clash Studio 管理台**：`http://<服务器IP>:3000`
- **Mihomo 混合代理端口**：`<服务器IP>:7890`（HTTP / SOCKS5）
- **Mihomo 控制面板 / API**：`http://<服务器IP>:9090`

### 3. 生成配置并自动热重载

1. 登录 Clash Studio，进入 **「多内核模板中心」**，选择任意一套 **Mihomo 模板**（如 *Mihomo 通用分流配置* 或 *Mihomo Smart 智能权重模板*）。
2. 点击 **「一键注入生成配置」**：
   - **保存文件名**填 `config.yaml`（直接覆盖主配置）或自定义名称如 `mihomo-pro.yaml`（共享卷模式下同样支持直接将 Mihomo 切换到任意文件名！）；
   - 填入机场订阅 URL 或粘贴节点分享链接；
   - **注意**：在默认 Bridge 桥接端口映射模式下，生成进入编辑器后请到 **「TUN配置」** 标签页将 **启用TUN模式 (`tun.enable`)** 设为关闭（关闭状态），并确认 **「基础配置」** 中 `允许局域网连接 (allow-lan)` 为开启、`外部控制器` 为 `0.0.0.0:9090`。
3. 点击右上角 **「保存配置」**：
   - 由于 `MIHOMO_AUTO_RELOAD=true` 已默认开启，保存瞬间会自动调用 `PUT http://mihomo:9090/configs?force=true` 完成热重载！
   - 你也可以随时在「配置工作台」列表中点击任意 Mihomo 配置右侧的 **「热重载」** 按钮，秒级切换当前生效的配置文件。

> **容器内网规则集加速技巧**：当两容器处于同一 `clash-studio-net` 网络时，若你在配置中引用了 Clash Studio 托管的本地 `rules/` 规则集，可将规则 URL 中的主机地址写为 `http://clash-studio:3000/api/sub/<SubToken>/rules/direct.list`，实现容器内网零延迟拉取。

---

## 二、 方案 B：已有的独立 Mihomo 容器 / 跨服务器联动

如果你的 Mihomo 容器已经单独运行在另一台 NAS、软路由或云服务器上（与 Clash Studio **没有共享磁盘目录**），可通过以下两种方式配合：

### 方式 1：HTTP 内容推送热重载（`payload` 模式）

1. 确保目标 Mihomo 配置中已开启外部控制器（如 `external-controller: 0.0.0.0:9090` 及强密码 `secret`），且 Clash Studio 所在机器能访问该 `IP:9090`。
2. 打开 Clash Studio 顶部导航栏的 **「Mihomo 联动」** 按钮：
   - **Controller 地址**：填写 `http://<Mihomo所在IP>:9090`
   - **API Secret 密钥**：填写 Mihomo 配置中的 `secret`
   - **热重载方式**：切换为 **「HTTP 内容推送 (跨机无共享卷)」**
   - 点击 **「测试连接」**，看到绿色提示 `连接成功！Mihomo 内核版本：v1.19.x` 后点击保存。
3. 此后每次点击保存或「热重载到 Mihomo」，Clash Studio 都会通过 HTTP 直接将完整 YAML 文本推送至远端 Mihomo 内存立即生效。

### 方式 2：客户端订阅直链拉取（`Sub Token` 模式）

适合软路由插件（OpenClash / Nikki）或不希望开放 `9090` 端口的场景：
1. 在 Clash Studio「配置工作台」点击目标文件右侧的 **「订阅直链」**，复制形如 `http://<Studio地址>:3000/api/sub/<SubToken>/config/my-config.yaml` 的只读直链。
2. 将该直链粘贴到软路由插件或客户端的「配置订阅」中定时更新即可。

---

## 三、 方案 C：Linux 宿主机 / 旁路由开启 TUN 透明代理

若要在 Linux 服务器或旁路由上让 Mihomo Docker 接管全局/局域网透明流量（保持模板中的 `tun.enable: true`）：

1. 修改 `docker-compose.yml` 中的 `mihomo` 服务，开启 `NET_ADMIN`、挂载 `/dev/net/tun` 并使用 `host` 网络模式：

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

2. 由于 `mihomo` 切换到了 `network_mode: host`，不在 Docker Bridge 子网内，请将 `clash-studio` 的 `MIHOMO_CONTROLLER_URL` 改为宿主机局域网 IP（例如 `http://192.168.1.2:9090`），或在 `clash-studio` 服务下添加 `extra_hosts: ["host.docker.internal:host-gateway"]` 并将地址填为 `http://host.docker.internal:9090`。

---

## 四、 常见问题排查

| 现象 | 原因分析 | 解决方法 |
| :--- | :--- | :--- |
| Mihomo 容器反复重启，日志提示 `operation not permitted` 或找不到 `tun` | 配置开启了 `tun.enable: true`，但容器未授予 `NET_ADMIN` 与 `/dev/net/tun` | 普通端口代理场景在 Clash Studio「TUN配置」中关闭 `启用TUN模式`；透明网关场景按方案 C 开启容器权限 |
| 点击「测试连接」提示 `无法连接到 Mihomo Controller` | Mihomo 监听在 `127.0.0.1:9090`，外部或其他容器无法访问 | 将配置中的 `external-controller` 改为 `0.0.0.0:9090` 并重启一次 Mihomo 容器 |
| 热重载提示 `401 鉴权失败，请检查 Secret 密钥` | Mihomo `config.yaml` 中的 `secret` 与 Clash Studio 填写的不一致 | 在顶部「Mihomo 联动」弹窗中更新为与 `config.yaml` 一致的 `secret` |
| 局域网其他设备连不上 `7890` 代理端口 | `allow-lan` 为 `false` 或 `bind-address` 限制了回环地址 | 在「基础配置」中开启 `允许局域网连接`，并将 `绑定地址` 设为 `*` |
