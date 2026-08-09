# SharePhotos · 相簿

轻量相册共享网站:单管理员创建相册、上传原始照片;访客通过链接免登录浏览、查看 EXIF 信息并下载原图。桌面端与移动端响应式适配。

## 功能

- 管理员登录(用户名 + 密码,配置于 `.env`)
- 相册:创建 / 编辑 / 删除、标题、描述、封面图、可选访问密码
- 照片:批量上传(拖拽 + 多选)、保留原图、自动生成缩略图与中等图、EXIF 信息展示(拍摄时间 / 相机 / 镜头 / 参数 / GPS)、删除、设封面
- HEIC 支持:上传与热文件夹导入均可接受 iPhone 的 `.heic/.heif` 文件,自动解码转存为 JPEG 原图(保留 EXIF 元数据)
- 访客:免登录浏览相册与照片,大图查看器(键盘方向键 / 触屏滑动),下载原图
- 相册访问密码:服务端强制校验,未通过无法浏览照片或下载原图
- 热文件夹导入:把照片直接拷到服务器的 `data/import/<相册标题>/` 目录,系统自动扫描入库、生成缩略图并归档,无需浏览器上传
- WebP 浏览提速:自动生成同尺寸 WebP 变体,浏览器自动优先加载 WebP、兼容时回退 JPEG

## 技术栈

Node.js 18+ · Express · better-sqlite3 · sharp · exifr · multer · 原生 HTML/CSS/JS(无构建步骤)· node:test + supertest

## 快速开始

```bash
npm install
cp .env.example .env        # 修改管理员账号密码与 SESSION_SECRET
npm start                   # 默认 http://localhost:3000
```

管理后台:`http://<host>:3000/admin`

`.env` 必填项:

| 变量 | 说明 |
| --- | --- |
| `ADMIN_USERNAME` | 管理员用户名 |
| `ADMIN_PASSWORD` | 管理员密码 |
| `SESSION_SECRET` | Cookie 签名密钥(至少 16 字符)。生成:`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `PORT` | 监听端口,默认 3000 |
| `DATA_DIR` | 数据目录,默认 `data/`(含数据库、原图、缩略图) |

## 热文件夹导入

照片无需通过网页上传,直接放入服务器上的导入目录即可自动入库:

```bash
# 在服务器上(以本项目为工作目录)
mkdir -p data/import/我的旅行
cp ~/photos/*.jpg data/import/我的旅行/
```

系统每隔 `IMPORT_INTERVAL` 毫秒(默认 3000)扫描一次 `data/import/`:

- 每个子文件夹名即相册标题,不存在则自动创建
- 导入成功的照片:缩略图/中图/WebP 自动生成,原图归档到 `data/import/done/<相册标题>/`
- 导入失败的文件保留在原处,可修正后等待下一次扫描重试
- 后台管理页可见扫描状态与每次结果

`.env` 相关变量:

| 变量 | 说明 |
| --- | --- |
| `IMPORT_INTERVAL` | 扫描间隔毫秒,默认 3000 |
| `IMPORT_CONCURRENCY` | 同时处理的照片数,默认 2 |
| `IMPORT_ENABLED` | 是否启用,默认 `true` |

## 生产部署

> 📖 详细的逐步部署教程见 [`docs/DEPLOY.md`](docs/DEPLOY.md)(从拉取仓库到 HTTPS 全流程)。

### 一键部署(推荐)

在服务器上拉取代码后直接执行:

```bash
git clone https://github.com/Larisea/photo-share.git /opt/sharephotos
cd /opt/sharephotos
bash deploy.sh                    # 默认端口 3000
# bash deploy.sh --port 8080      # 指定端口
# SERVICE_USER=sharephotos bash deploy.sh   # 以专用用户运行
```

脚本会自动:安装 Node.js(若缺失)→ 安装依赖 → 生成 `.env`(随机管理员密码与密钥,并显示一次)→ 注册 systemd 服务并开机自启 → 启动并自检健康接口。

### 使用 pm2

```bash
npm install --omit=dev
npm i -g pm2
pm2 start src/server.js --name sharephotos
pm2 save && pm2 startup
```

### 使用 systemd

创建 `/etc/systemd/system/sharephotos.service`:

```ini
[Unit]
Description=SharePhotos
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/opt/sharephotos
EnvironmentFile=/opt/sharephotos/.env
ExecStart=/usr/bin/node /opt/sharephotos/src/server.js
Restart=always

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now sharephotos
```

### HTTPS 反向代理(Caddy 自动签发证书)

```caddyfile
photos.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

nginx:

```nginx
server {
    listen 80;
    server_name photos.example.com;
    client_max_body_size 500M;          # 允许大图上传
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## 备份

整个 `data/` 目录就是全部数据(数据库 + 原图 + 缩略图 + 导入目录),定期打包即可:

```bash
tar -czf sharephotos-backup.tar.gz data/
```

## 测试

```bash
npm test
```

## 目录结构

```
├─ src/            # Express 后端
│  ├─ routes/      # 管理 / 访客 / 文件 API
│  ├─ services/    # 相册与照片业务逻辑
│  └─ utils/       # sharp 缩略图、exifr、文件操作
├─ public/         # 前端页面(index / album / admin)
├─ test/           # 集成测试
└─ data/           # 运行时数据(不入库)
```

## 安全说明

- 管理员密码与相册访问密码均以 bcrypt 哈希存储
- 登录接口带内存限速(10 次 / 分钟)
- 文件服务仅接受服务端生成的数字文件名,杜绝路径穿越
- 生产环境请务必置于 HTTPS 之后(如 Caddy / nginx)
