#!/usr/bin/env bash
#
# SharePhotos 一键部署脚本
# 适用于 Debian / Ubuntu / CentOS 等 Linux 服务器
#
# 用法:
#   bash deploy.sh                  # 默认端口 3000,自动安装 Node.js 与依赖
#   bash deploy.sh --port 8080      # 指定端口
#   SERVICE_USER=sharephotos bash deploy.sh   # 以专用用户运行(更安全)
#
# 脚本会自动:
#   1. 检查 / 安装 Node.js >= 18
#   2. 安装项目依赖
#   3. 生成 .env(若不存在,随机管理员密码与密钥)
#   4. 注册服务并开机自启(systemd,退回 pm2,再退回 nohup)
#   5. 启动并自检健康接口
set -euo pipefail

APP_NAME="sharephotos"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${PORT:-3000}"
SERVICE_USER="${SERVICE_USER:-}"
GENERATED_ENV=0

GREEN='\033[1;32m'; YELLOW='\033[1;33m'; RED='\033[1;31m'; NC='\033[0m'
log()  { echo -e "${GREEN}[deploy]${NC} $*"; }
warn() { echo -e "${YELLOW}[warn]${NC} $*"; }
die()  { echo -e "${RED}[error]${NC} $*" >&2; exit 1; }

while [ $# -gt 0 ]; do
  case "$1" in
    --port) PORT="$2"; shift 2 ;;
    --port=*) PORT="${1#*=}"; shift ;;
    *) die "未知参数: $1 (用法: bash deploy.sh [--port 端口])" ;;
  esac
done

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 || die "需要 root 权限或 sudo 命令"
  SUDO="sudo"
fi

cd "$APP_DIR"

# ---------- 1. Node.js ----------
ensure_node() {
  if command -v node >/dev/null 2>&1; then
    major="$(node -v | sed 's/^v//;s/\..*//')"
    if [ "$major" -ge 18 ]; then
      log "Node.js $(node -v) 已满足要求"
      return
    fi
    warn "Node.js 版本过低($(node -v)),将升级到 22.x"
  else
    log "未检测到 Node.js,开始安装 22.x"
  fi

  if command -v apt-get >/dev/null 2>&1; then
    $SUDO curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO bash -
    $SUDO apt-get install -y nodejs
  elif command -v dnf >/dev/null 2>&1; then
    $SUDO curl -fsSL https://rpm.nodesource.com/setup_22.x | $SUDO bash -
    $SUDO dnf install -y nodejs
  elif command -v yum >/dev/null 2>&1; then
    $SUDO curl -fsSL https://rpm.nodesource.com/setup_22.x | $SUDO bash -
    $SUDO yum install -y nodejs
  else
    die "未识别的包管理器,请先手动安装 Node.js >= 18 后重试"
  fi
  log "Node.js $(node -v) 安装完成"
}

# ---------- 2. 依赖 ----------
ensure_deps() {
  log "安装项目依赖(生产模式)..."
  npm install --omit=dev --no-audit --no-fund
}

# ---------- 3. .env ----------
ensure_env() {
  if [ -f .env ]; then
    log ".env 已存在,保留现有配置"
    return
  fi
  log "生成 .env(随机管理员密码与密钥)"
  GENERATED_ENV=1

  local pass secret
  pass="$(head -c 18 /dev/urandom | base64 | tr -d '/+=' | head -c 16)"
  if command -v openssl >/dev/null 2>&1; then
    secret="$(openssl rand -hex 32)"
  else
    secret="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
  fi

  cat > .env <<EOF
ADMIN_USERNAME=admin
ADMIN_PASSWORD=${pass}
SESSION_SECRET=${secret}
PORT=${PORT}
DATA_DIR=data
EOF

  $SUDO chmod 600 .env
  log "已生成 .env"
}

# ---------- 4. 服务注册 ----------
systemd_service() {
  local unit="/etc/systemd/system/${APP_NAME}.service"
  local node_path exec_start user_line=""
  node_path="$(command -v node)"
  exec_start="${node_path} ${APP_DIR}/src/server.js"

  if [ -n "$SERVICE_USER" ] && [ "$(id -u)" -eq 0 ]; then
    if ! id "$SERVICE_USER" >/dev/null 2>&1; then
      $SUDO useradd -r -m -d "/opt/${APP_NAME}" "$SERVICE_USER"
      log "已创建专用用户 $SERVICE_USER"
    fi
    $SUDO mkdir -p "$APP_DIR/data"
    $SUDO chown -R "$SERVICE_USER":"$SERVICE_USER" "$APP_DIR"
    user_line="User=${SERVICE_USER}"
  fi

  $SUDO tee "$unit" >/dev/null <<EOF
[Unit]
Description=SharePhotos - Photo Album Sharing
After=network.target

[Service]
Type=simple
WorkingDirectory=${APP_DIR}
EnvironmentFile=${APP_DIR}/.env
ExecStart=${exec_start}
Restart=always
RestartSec=3
${user_line}

[Install]
WantedBy=multi-user.target
EOF

  $SUDO systemctl daemon-reload
  $SUDO systemctl enable --now "${APP_NAME}.service"
  log "已通过 systemd 启动并设置开机自启"
}

pm2_service() {
  log "未检测到 systemd,改用 pm2 常驻"
  if ! command -v pm2 >/dev/null 2>&1; then
    $SUDO npm install -g pm2
  fi
  $SUDO pm2 start "$APP_DIR/src/server.js" --name "$APP_NAME" --update-env
  $SUDO pm2 save
  if [ "$(id -u)" -eq 0 ]; then
    $SUDO pm2 startup systemd -u root --hp /root || warn "pm2 开机自启配置失败(可稍后手动执行 pm2 startup)"
  fi
}

nohup_service() {
  warn "既无 systemd 也无 pm2,使用 nohup 后台运行(重启后需手动启动)"
  $SUDO mkdir -p "$APP_DIR/data"
  if [ -n "$SERVICE_USER" ]; then
    $SUDO nohup su -s /bin/bash "$SERVICE_USER" -c "cd '$APP_DIR' && node src/server.js >> '$APP_DIR/data/app.log' 2>&1 &"
  else
    nohup node src/server.js >> "$APP_DIR/data/app.log" 2>&1 &
  fi
}

setup_service() {
  if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
    systemd_service
  elif command -v pm2 >/dev/null 2>&1 || command -v npm >/dev/null 2>&1; then
    pm2_service
  else
    nohup_service
  fi
}

# ---------- 5. 健康自检 ----------
wait_healthy() {
  local tries=0
  log "等待服务就绪 http://127.0.0.1:${PORT}/health ..."
  while [ "$tries" -lt 30 ]; do
    if curl -fsS "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1 ||
       wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" >/dev/null 2>&1; then
      log "健康检查通过 ✓"
      return 0
    fi
    tries=$((tries + 1))
    sleep 1
  done
  warn "健康检查超时,请查看日志: journalctl -u ${APP_NAME} 或 cat ${APP_DIR}/data/app.log"
}

# ---------- 主流程 ----------
ensure_node
ensure_deps
ensure_env
setup_service
wait_healthy

echo
echo "=========================================================="
echo "  相簿 SharePhotos 部署完成"
echo "----------------------------------------------------------"
echo "  访问地址:   http://<服务器IP>:${PORT}"
echo "  管理后台:   http://<服务器IP>:${PORT}/admin"
if [ "$GENERATED_ENV" = "1" ]; then
  echo "  管理员:     admin"
  echo "  管理员密码: $(grep '^ADMIN_PASSWORD=' .env | cut -d= -f2)"
  echo "  (密码仅本次显示,请妥善保存)"
fi
echo "=========================================================="
echo "  建议使用 Caddy/nginx 配置 HTTPS 后再对外提供服务。"
