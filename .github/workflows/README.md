# GitHub Actions 工作流说明

本仓库内置两条自动化流水线，覆盖**日常提交语法与测试自动核验**以及**多架构 Docker 镜像自动构建推送**。

---

## 1. 自动语法与测试核验 (`ci.yml`)

- **触发条件**：每次推送到 `main` / `master` 分支、提交 `Pull Request` 或在 Actions 页面手动触发。
- **自动核验内容**：
  1. **源码与多内核资产语法核验 (`npm run verify`)**：检查全部后端 JS 语法、17 套内置多内核模板（Mihomo YAML / sing-box JSON / dae & honk）、规则集文件以及 `docker-compose.yml` 语法完整性。
  2. **前端类型检查与构建 (`vue-tsc` + `vite build`)**：校验全部 TypeScript 类型与 Vue 3 组件模板编译。
  3. **后端自动化集成测试 (`npm test`)**：运行 80+ 项单元与集成测试（鉴权、CSRF、SSRF、多内核模板渲染、MySQL/PostgreSQL 存储与双向迁移、WebDAV 备份恢复、Mihomo 热重载）。
  4. **Docker 编排与镜像构建校验**：校验 `docker-compose.yml` 在所有 Profile 组合（单机 / `mihomo` / `mysql` / `postgres`）下的配置合法性，并实际执行多阶段 `Dockerfile` 构建冒烟测试。

---

## 2. Docker 多架构镜像自动构建与推送 (`docker-publish.yml`)

### 触发条件
1. 在 GitHub 上发布新 **Release**（如 `v1.0.0`）时自动触发；
2. 在 GitHub 仓库的 **Actions -> Build and Publish Docker Image -> Run workflow** 手动触发。

> 镜像推送前会自动执行 `pre-publish-verify` 测试门禁，只有语法检查与单元测试全部通过才会构建并推送镜像。

### 推送目标仓库
1. **默认自动推送至 GitHub Container Registry (`ghcr.io`)**（无需配置任何额外密钥，直接使用 GitHub 内置 `GITHUB_TOKEN`）：
   - `ghcr.io/<你的GitHub用户名小写>/<仓库名>:latest`
   - `ghcr.io/<你的GitHub用户名小写>/<仓库名>:v1.0.0`
2. **可选同时推送至 Docker Hub**：
   - 如需同步推送到 Docker Hub，只需在 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 中添加：
     - Repository Variable：`DOCKERHUB_USERNAME`（你的 Docker Hub 用户名）
     - Repository Secret：`DOCKERHUB_TOKEN`（Docker Hub Access Token）
   - 未配置上述变量时，Docker Hub 步骤会自动跳过，不影响 GHCR 正常发布。

### 支持的架构平台
- `linux/amd64` (x86_64 服务器 / PC)
- `linux/arm64` (ARM64 服务器 / 树莓派 / Apple Silicon / 软路由盒子)

### 公开 GHCR 镜像可见性
首次推送后 GHCR 包默认为 Private，如需允许公开免登录 `docker pull`：
1. 打开你的 GitHub 主页 `Packages` 标签页，进入对应的镜像包；
2. 点击右上角 **Package settings** -> 底部 **Danger Zone -> Change visibility** -> 设为 **Public**。
