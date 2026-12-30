@echo off
chcp 65001 >nul
echo ====================================
echo Clash Studio - Docker Compose 启动
echo ====================================
echo.

echo 检查 Docker 是否安装...
docker --version >nul 2>&1
if errorlevel 1 (
    echo [错误] 未检测到 Docker，请先安装 Docker Desktop
    echo 下载地址: https://www.docker.com/products/docker-desktop
    pause
    exit /b 1
)

docker --version
echo.

echo 检查 Docker 是否运行...
docker ps >nul 2>&1
if errorlevel 1 (
    echo [错误] Docker 未运行，请先启动 Docker Desktop
    pause
    exit /b 1
)

if not exist ".env" (
    echo [提示] 未检测到 .env 文件，请先复制 .env.example 为 .env 并修改账号密码配置！
    pause
    exit /b 1
)

echo.
echo ====================================
echo 使用 Docker Compose 构建并启动服务
echo （自动读取 .env 中的 COMPOSE_PROFILES 按需启用 mihomo / mysql / postgres）
echo ====================================
echo.

docker compose up -d --build

if errorlevel 1 (
    echo [错误] Docker Compose 启动失败
    pause
    exit /b 1
)

echo.
echo ====================================
echo 启动完成！
echo ====================================
echo.
echo 访问地址: http://localhost:3000
echo.
echo 查看日志: docker compose logs -f
echo 停止服务: docker compose down
echo ====================================
echo.

pause
