# 相册共享网站设计文档

**日期:** 2026-08-09
**状态:** 已批准

## 1. 目标

搭建一个相册共享网站:单管理员创建相册、上传原始照片;访客通过链接免登录浏览相册、查看照片 EXIF 信息并下载原图。支持电脑端与移动端。

## 2. 需求总结

- 单管理员:用户名 + 密码登录(配置在 `.env`),管理相册与照片
- 访客:免登录浏览、查看 EXIF、下载原图
- 原图上传:保留原始文件,支持多选/拖拽
- 相册:标题、描述、封面图、可选访问密码
- 照片:EXIF 信息展示(拍摄时间、相机、镜头、参数、GPS)
- 响应式:电脑端 + 移动端
- 照片规模:JPG 为主,数百张,单张 5-30MB

## 3. 技术选型

- Node.js 18+ / Express
- better-sqlite3(元数据存储)
- sharp(缩略图生成、图片校验、EXIF 自动转正)
- exifr(EXIF 信息提取)
- multer(文件上传)
- 原生 HTML/CSS/JS 前端(无构建步骤)
- node:test + supertest 测试

## 4. 架构

单体 Express 应用,同时服务 3 个静态页面与 JSON API。

```
SharePhotos/
├─ src/
│  ├─ server.js          # Express 入口,挂载路由与静态资源
│  ├─ config.js          # 读取/校验 .env
│  ├─ db.js              # SQLite 打开 + 建表迁移
│  ├─ auth.js            # 签名 Cookie 签发/校验中间件、登录限速
│  ├─ routes/admin.js    # 管理 API
│  ├─ routes/public.js   # 访客 API
│  ├─ routes/files.js    # 文件服务
│  ├─ services/albums.js # 相册业务逻辑
│  ├─ services/photos.js # 上传流程编排
│  └─ utils/image.js     # sharp 封装
│  └─ utils/exif.js      # exifr 封装
├─ public/               # index.html album.html admin.html + css/js
├─ data/                 # uploads/ thumbs/ app.db(运行时生成,git 忽略)
├─ test/                 # node:test 集成测试 + fixtures
└─ docs/superpowers/     # 文档
```

## 5. 数据模型

```sql
CREATE TABLE albums (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_photo_id INTEGER,
  access_password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,          -- 磁盘存储文件名(服务器生成)
  original_name TEXT NOT NULL,     -- 原始上传文件名(用于下载)
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  exif_data TEXT,                  -- JSON 字符串
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_photos_album ON photos(album_id);
```

## 6. 文件存储

- 原图:`data/uploads/<albumId>/<photoId>.jpg`(服务器命名,防路径穿越)
- 缩略图:`data/thumbs/<photoId>-thumb.jpg`(400px,网格用)
- 中等图:`data/thumbs/<photoId>-medium.jpg`(1600px,大图查看用)
- 上传流程:multer 存临时文件 → sharp 校验/取尺寸/自动转正 → 生成 thumb/medium → exifr 提取 EXIF → 入库 → 移动原图

## 7. 页面与 API

页面:`/`(相册列表)、`/album/:id`(相册页)、`/admin`(管理后台)

访客 API:
- `GET /api/albums` — 相册列表(含封面缩略图)
- `GET /api/albums/:id` — 相册详情
- `GET /api/albums/:id/photos` — 照片列表(分页)
- `POST /api/albums/:id/auth` — 校验访问密码,签发相册 Cookie
- `GET /files/albums/:albumId/:photoId/original` — 原图下载
- `GET /files/thumbs/:photoId-{thumb|medium}.jpg` — 缩略图

管理 API:
- `POST /api/admin/login`、`POST /api/admin/logout`
- `GET /api/admin/me`
- `POST/PUT/DELETE /api/admin/albums`
- `POST /api/admin/albums/:id/photos` — 上传
- `DELETE /api/admin/photos/:id`

## 8. 安全

- 管理员密码 bcrypt 哈希,登录接口内存限速(10 次/分)
- 登录态用 HMAC 签名 Cookie(SameSite=Lax),无 session 存储
- 相册访问密码由服务端强制校验,未通过时照片列表与原图下载均不可用
- 上传严格校验(仅图片、sharp 解码验证),磁盘文件名服务端生成
- 文件服务路径安全:仅接受数字 photoId,解析到固定目录
- HTTPS 由反向代理(Caddy/nginx)终结

## 9. 测试

- node:test + supertest 集成测试
- 测试用例:相册 CRUD、上传、密码校验、下载、路径安全、EXIF 解析
- 测试图片夹具:生成一张带 EXIF 的测试 JPG

## 10. 部署

- `npm install` + 配置 `.env` → `npm start`
- README 提供 systemd/pm2 与 Caddy HTTPS 说明
