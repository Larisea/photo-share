# SharePhotos 服务器部署教程

> 本文从「在服务器上克隆仓库」开始,一步步带你完成部署、HTTPS、日常管理与更新。
> 全程约 10 分钟。操作系统以 Ubuntu/Debian 为例,CentOS 也适用(命令略有差异,文中会标注)。

---

## 0. 前置要求

- 一台 Linux 服务器(VPS),建议 1 核 1G 以上
- 已开放 **3000** 端口(或自定义端口)的防火墙/安全组入站规则
- 最好有一个域名并解析到服务器 IP(用于 HTTPS,可选)
- 你有服务器的 root 权限,或 sudo 权限

---

## 1. 登录服务器

用 SSH 登录你的服务器:

```bash
ssh root@<你的服务器IP>
```

或使用你的终端软件(如 Xshell / Windows Terminal)连接。

---

## 2. 准备基础工具

确认 `git`、`curl`、`wget` 可用,缺失则安装:

```bash
# Ubuntu / Debian
sudo apt-get update
sudo apt-get install -y git curl wget

# CentOS
sudo yum install -y git curl wget
```

---

## 3. 从仓库拉取代码

```bash
git clone https://github.com/Larisea/photo-share.git /opt/sharephotos
cd /opt/sharephotos
```

> 提示:如果提示目录已存在,可先 `sudo rm -rf /opt/sharephotos` 后重新克隆。

查看一下目录内容确认拉取成功:

```bash
ls
```

应能看到 `deploy.sh`、`package.json`、`src/`、`public/`、`README.md` 等文件。

---

## 4. 一键部署

```bash
bash deploy.sh
```

脚本会自动完成以下工作,全程无需你干预:

1. 检测 Node.js,若缺失或版本低于 18 则自动安装 22.x
2. 安装项目生产依赖(`npm install --omit=dev`)
3. 首次生成 `.env` 配置文件(随机管理员密码 + 随机签名密钥)
4. 注册为 **systemd** 服务并设置开机自启
5. 启动服务并自检健康接口

**部署成功后,终端会打印:**

```
==========================================================
  相簿 SharePhotos 部署完成
----------------------------------------------------------
  访问地址:   http://<服务器IP>:3000
  管理后台:   http://<服务器IP>:3000/admin
  管理员:     admin
  管理员密码: <随机生成的密码>
==========================================================
```

> ⚠️ **请立即保存这串管理员密码**,它只在首次部署时显示一次。
> 如果没来得及保存,可稍后在 `.env` 中查看(`cat /opt/sharephotos/.env`)。

### 自定义端口

```bash
bash deploy.sh --port 8080
```

### 以专用用户运行(更安全,可选)

```bash
SERVICE_USER=sharephotos bash deploy.sh
```

---

## 5. 验证部署

浏览器打开(把 IP 换成你自己的):

- 相册首页:`http://<服务器IP>:3000`
- 管理后台:`http://<服务器IP>:3000/admin`

命令行自检:

```bash
curl http://127.0.0.1:3000/health
```

看到 `{"ok":true}` 即正常。

用浏览器打开 `/admin`,输入 `admin` 和你保存的密码,创建一个测试相册并上传一张照片试试。

---

## 6. 服务管理常用命令

```bash
# 查看运行状态
sudo systemctl status sharephotos

# 查看实时日志
sudo journalctl -u sharephotos -f

# 重启
sudo systemctl restart sharephotos

# 停止
sudo systemctl stop sharephotos

# 开机自启(部署时已默认开启)
sudo systemctl enable sharephotos
```

---

## 7. 配置 HTTPS(强烈建议)

### 方式一:Caddy(推荐,自动签发并续期证书)

安装 Caddy:

```bash
sudo apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update
sudo apt-get install caddy
```

编辑 Caddy 配置,把域名和端口换成你自己的:

```bash
sudo nano /etc/caddy/Caddyfile
```

内容:

```
photos.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

> 替换 `photos.example.com` 为你的域名,并确保域名已解析到本服务器。

生效:

```bash
sudo systemctl reload caddy
```

然后直接用 `https://photos.example.com` 访问即可,Caddy 会自动签发并续期证书。

### 方式二:nginx

安装 nginx:

```bash
sudo apt-get install -y nginx certbot python3-certbot-nginx
```

创建站点配置:

```bash
sudo nano /etc/nginx/sites-available/sharephotos
```

内容:

```nginx
server {
    listen 80;
    server_name photos.example.com;

    client_max_body_size 500M;   # 允许大图上传

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

启用并签发证书:

```bash
sudo ln -s /etc/nginx/sites-available/sharephotos /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d photos.example.com
```

---

## 8. 更新到最新版本

```bash
cd /opt/sharephotos
git pull
sudo npm install --omit=dev --no-audit --no-fund
sudo systemctl restart sharephotos
```

> `data/`(数据库、照片)与 `.env`(配置)不受更新影响,可放心拉取。

---

## 9. 备份

整个 `data/` 目录就是全部数据(数据库 + 原图 + 缩略图)。定期打包即可:

```bash
cd /opt/sharephotos
tar -czf ~/sharephotos-backup-$(date +%F).tar.gz data/ .env
```

还原:

```bash
cd /opt/sharephotos
tar -xzf ~/sharephotos-backup-XXXX-XX-XX.tar.gz
sudo systemctl restart sharephotos
```

建议配合 cron 每周自动备份:

```bash
crontab -e
# 追加一行:每周日凌晨 3 点备份
0 3 * * 0 cd /opt/sharephotos && tar -czf /root/backups/sharephotos-$(date +\%F).tar.gz data/ .env
```

---

## 10. 常见问题排查

| 现象 | 处理方法 |
| --- | --- |
| 浏览器打不开 | 检查安全组/防火墙是否放行端口:`sudo ufw status`;确认服务在运行:`sudo systemctl status sharephotos` |
| 上传大图失败(413) | 反向代理需设置 `client_max_body_size`(见 nginx 示例),直连则无需处理 |
| 管理员密码忘了 | `cat /opt/sharephotos/.env` 查看;或 `nano .env` 修改后 `sudo systemctl restart sharephotos` |
| 服务起不来 | 看日志:`sudo journalctl -u sharephotos -n 50`;常见原因是 `.env` 里的 `SESSION_SECRET` 太短(需 ≥16 字符) |
| 端口被占用 | 修改 `.env` 中的 `PORT` 后重启;或 `sudo lsof -i:3000` 查看占用进程 |
| 照片无法访问 | 确认 `data/` 目录有写权限:`sudo chown -R $USER /opt/sharephotos/data` |

---

## 11. 架构备忘

```
浏览器 ──HTTPS──▶ Caddy/nginx ──▶ sharephotos.service (Node.js, :3000)
                                        │
                                        ├─ SQLite 数据库 (data/app.db)
                                        ├─ 原图 (data/uploads/)
                                        └─ 缩略图 (data/thumbs/)
```

- 单服务、单进程,占用低,1 核 1G 服务器可稳定运行
- 所有数据都在 `data/` 目录,备份它即备份一切
