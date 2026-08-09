# 相册共享网站实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 单管理员可建相册/传原图,访客免登录浏览、查看 EXIF 并可下载原图,支持电脑与移动端的响应式相册网站。

**Architecture:** Node.js + Express 单体应用,同时服务 3 个静态页面与 JSON API;better-sqlite3 存元数据,原图存本地磁盘,sharp 生成缩略图、exifr 提取 EXIF;管理员用 HMAC 签名 Cookie 认证,相册访问密码由服务端强制校验。

**Tech Stack:** Node.js 18+ / Express / better-sqlite3 / sharp / exifr / multer / 原生 HTML+CSS+JS / node:test + supertest

---

## 文件结构

```
SharePhotos/
├─ package.json, .env.example, .gitignore
├─ src/
│  ├─ server.js          # Express 入口
│  ├─ config.js          # 读取/校验 .env
│  ├─ db.js              # SQLite 打开 + 建表迁移
│  ├─ auth.js            # 签名 Cookie 签发/校验、登录限速
│  ├─ routes/admin.js    # 管理 API
│  ├─ routes/public.js   # 访客 API
│  ├─ routes/files.js    # 文件服务
│  ├─ services/albums.js # 相册业务逻辑
│  ├─ services/photos.js # 上传流程编排
│  └─ utils/image.js     # sharp 封装
│  └─ utils/exif.js      # exifr 封装
├─ public/
│  ├─ index.html  album.html  admin.html
│  ├─ css/style.css
│  └─ js/{gallery.js, album.js, admin.js, lightbox.js}
├─ data/                 # uploads/ thumbs/ app.db(运行时生成)
├─ test/                 # node:test 集成测试 + fixtures/
└─ docs/superpowers/
```

## 任务分解(TDD)

### 任务 1: 项目脚手架
- 创建 `package.json`、`.env.example`、`.gitignore`、`src/config.js`、`src/server.js` 最小骨架
- 测试:GET `/health` 返回 200

### 任务 2: 数据层
- 创建 `src/db.js`,建 `albums`、`photos` 表
- 测试:建表、相册级联删除

### 任务 3: 认证
- 创建 `src/auth.js`:HMAC 签名 Cookie、登录限速
- 测试:错误密码 401、限速、签名篡改被拒

### 任务 4: 相册管理 API
- 创建 `src/services/albums.js`、`src/routes/admin.js`(相册 CRUD)
- 测试:未登录 401、CRUD 成功、密码哈希存储

### 任务 5: 照片上传
- 创建 `src/utils/image.js`、`src/utils/exif.js`、`src/services/photos.js`
- 测试:上传成功生成文件+入库、非图片 400

### 任务 6: 访客 API 与密码校验
- 创建 `src/routes/public.js`
- 测试:无密码可直看、有密码未校验 403、校验后可看

### 任务 7: 文件服务
- 创建 `src/routes/files.js`
- 测试:下载成功、路径穿越拒绝、密码相册未授权下载 403

### 任务 8: 前端·相册列表页
- `public/index.html` + `public/js/gallery.js`

### 任务 9: 前端·相册页
- `public/album.html` + `public/js/album.js` + `public/js/lightbox.js`

### 任务 10: 前端·管理后台
- `public/admin.html` + `public/js/admin.js`

### 任务 11: 响应式与视觉打磨
- `public/css/style.css` 移动端优先

### 任务 12: 部署文档
- `README.md`:systemd/pm2、Caddy HTTPS、备份

### 任务 13: 端到端验证
- 起服务 curl 走通「建相册→上传→访客浏览→密码→下载」全流程
