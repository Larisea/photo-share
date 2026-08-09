# 热文件夹导入 + WebP 浏览提速 设计文档

**日期:** 2026-08-09
**状态:** 已批准

## 1. 背景与目标

现有 SharePhotos 只支持通过浏览器上传照片(`POST /api/admin/albums/:id/photos`)。上传受网络带宽限制很慢;同时国内小带宽服务器上浏览相册时,1600px JPEG 中图单张可达 500KB-2MB,加载缓慢。

两个目标:

1. **热文件夹自动导入**:把照片直接拷贝到服务器上的 `data/import/` 目录,系统自动识别、入库、生成缩略图,无需浏览器上传。
2. **浏览提速(画质不变)**:在不降低画质的前提下,用 WebP 编码同尺寸中图/缩略图,前端优先加载 WebP,旧浏览器回退 JPEG。

## 2. 需求总结

### 2.1 热文件夹导入

- 目录约定:`data/import/<相册标题>/` 下的图片自动导入到标题对应的相册;相册不存在则自动创建。
- 自动触发:服务端轮询扫描,无需浏览器操作。
- 导入成功后原文件归档到 `data/import/done/<相册标题>/`(在源文件被移入 uploads 之前复制,不删除,可回溯)。
- 处理中保护:文件大小在两次连续扫描间稳定才处理,避免复制一半就导入。
- 失败文件保留在原处,不阻塞其他文件,可重试。
- 后台管理页显示导入状态(路径、是否在扫描、最近结果:成功/失败数)。
- 单张图导入流程与上传一致:sharp 校验 → 生成 thumb/medium/WebP → exifr 提取 EXIF → 入库 → 移入 `data/uploads/<albumId>/`。

### 2.2 WebP 提速

- `generateDerivatives` 额外生成 WebP 版本:
  - `<id>-medium.webp`:1600px, q90(与 JPEG medium 同尺寸)
  - `<id>-thumb.webp`:400px, q90(与 JPEG thumb 同尺寸)
- 文件服务 `files.js` 支持 `.webp` 访问(thumb/medium)。
- 前端 `album.js`(缩略图)与 `lightbox.js`(大图)改用 `<picture>` 优先 WebP,不支持时回退 JPEG。
- 原图下载保持原样,不生成 WebP。
- 相册封面(`coverUrl`,public.js)与后台照片网格继续使用 `-thumb.jpg`,不切换 WebP(明确决策,非遗漏)。

## 3. 技术选型

沿用现有栈(Node.js / Express / better-sqlite3 / sharp / exifr),新增:

- 轮询使用 `setInterval`(服务端已无构建步骤,无额外依赖)。
- sharp 已内置 WebP 编码,无需新依赖。

## 4. 架构与文件改动

### 4.1 热文件夹导入

```
SharePhotos/
├─ src/
│  ├─ config.js               # + importDir/importDoneDir/importInterval/importConcurrency/importEnabled
│  ├─ services/importer.js    # 新增:扫描、导入、归档、状态管理
│  ├─ services/photos.js      # 抽出 savePhotoFromFile(db, config, albumId, filePath, originalName)
│  ├─ routes/admin-import.js  # 新增:GET /api/admin/import/status
│  └─ server.js               # 挂载 admin-import 路由 + 启动轮询(仅在主进程)
├─ public/js/admin.js         # 后台「热文件夹导入」面板 + 轮询
├─ public/admin.html          # 面板容器
└─ data/import/               # 运行时生成(不入库)
   ├─ <相册标题>/             # 待导入照片
   └─ done/<相册标题>/        # 已导入归档
```

**importer.js 职责:**

- `startImporter({ db, config })`:启动 `setInterval`,默认每 3 秒扫描一次;若 `config.importEnabled === false` 则直接返回,不启动轮询。
- `scanOnce(db, config)`:遍历 `importDir` 下所有子目录(顶层目录名即相册标题,**显式排除 `importDoneDir`**,否则 `done` 会被当成相册标题反复重导入),对每个目录:
  1. 读取图片文件列表(扩展名 jpg/jpeg/png/webp/gif)。
  2. 跳过 `.part`/`.tmp` 等临时文件。
  3. 稳定性检查:记录上一轮各文件大小,当前大小与上轮不同则跳过该文件,视为复制中。
  4. 逐张导入,归档与入库次序:**先把原文件复制**到 `done/<标题>/`(此刻源文件仍存在),再调用 `savePhotoFromFile`(其内部把工作文件移动进 uploads)。若导入失败,删除刚写入的 `done/` 副本并记录原因,原文件留在 `import/<标题>/` 待重试。
- 内存状态 `importerState`:上一次扫描时间、是否正在扫描、本次/历史结果(`{ title, added, failed }` 列表)。
- 并发:`importConcurrency`(默认 2),复用 `mapLimit`。

**photos.js 抽出公共函数:**

```js
export async function savePhotoFromFile(db, config, albumId, filePath, originalName) {
  // analyzeImage -> INSERT 占位行 -> 生成 thumb/medium/webp -> rename 原图(移入 uploads) -> extractExif -> UPDATE
  // 失败时回滚 DB 行并清理已生成的衍生物
  // 注意:该函数把 filePath 移动进 uploads;归档到 done/ 由 importer 另行 copy 处理
}
```

`saveUploadedPhoto(db, config, albumId, file)` 改为读取 `file.path` 后调用 `savePhotoFromFile`,保持上传行为不变。

`savePhotoFromFile` 的错误契约:与 `saveUploadedPhoto` 一致——相册不存在抛 404(`status` 字段),非图片抛 400,均带 `err.status`。上传路由(admin-photos.js)与 importer 都据此把单张失败折叠进 `{ ok: false, error }`,不改现有上传错误语义。

**config.js 新增:**

```js
importDir: path.join(dataDir, 'import'),
importDoneDir: path.join(dataDir, 'import', 'done'),
importInterval: parseInt(env.IMPORT_INTERVAL || '3000', 10),
importConcurrency: parseInt(env.IMPORT_CONCURRENCY || '2', 10),
importEnabled: env.IMPORT_ENABLED !== 'false',   // 默认开启,可用 IMPORT_ENABLED=false 关闭
```

`data/import` 随其他目录一起 mkdir。

**admin-import.js:**

- `GET /api/admin/import/status` → `{ enabled, importDir, running, lastScanAt, results: [{ title, added, failed }] }`,其中 `enabled` 即 `config.importEnabled`。
- 复用 `requireAdmin`。

**后台 UI(admin.js):**

- Dashboard 增加「热文件夹导入」卡片:显示导入目录绝对路径、扫描状态、最近结果列表(相册标题 + 成功/失败)。
- `setInterval` 每 5 秒轮询 status,展示实时状态。

### 4.2 WebP

**image.js:**

```js
export async function generateDerivatives(filePath, { thumbPath, mediumPath }) {
  // 原有 JPEG 生成保持不变
  // 新增:
  await sharp(filePath, ...).resize(400, 400, { fit: 'cover', withoutEnlargement: true }).webp({ quality: 90 }).toFile(thumbWebpPath);
  await sharp(filePath, ...).resize(1600, 1600, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toFile(mediumWebpPath);
}
```

签名扩展为 `generateDerivatives(filePath, { thumbPath, mediumPath, thumbWebpPath, mediumWebpPath })`,现有调用方补齐参数。

**fsx.js:**

```js
export function thumbWebpPath(config, photoId, size) {
  return path.join(config.thumbsDir, `${photoId}-${size}.webp`);
}
```

**files.js:**

- 正则扩展为 `/^(\d+)-(thumb|medium)\.(jpg|webp)$/`。
- `.webp` 时 `Content-Type: image/webp`;`.jpg` 时 `image/jpeg`。
- 文件路径分别取 `thumbPath` 或 `thumbWebpPath`。
- 缓存头统一 `Cache-Control: public, max-age=86400`。

**public.js(photoUrls):**

```js
thumb:      `/files/thumbs/${photo.id}-thumb.jpg`,
thumbWebp:  `/files/thumbs/${photo.id}-thumb.webp`,
medium:     `/files/thumbs/${photo.id}-medium.jpg`,
mediumWebp: `/files/thumbs/${photo.id}-medium.webp`,
original:   `/files/albums/${photo.albumId}/${photo.id}/original`,
```

**album.js(缩略图)与 lightbox.js(大图):**

```js
function imgTag({ webp, jpg, alt }) {
  return `<picture>
    <source type="image/webp" srcset="${webp}" />
    <img src="${jpg}" alt="${alt}" loading="lazy" />
  </picture>`;
}
```

lightbox 中把 `<img id="lb-img">` 的赋值 `img.src = photo.medium` 改为 `<picture>` 结构(优先 WebP 源、回退 JPEG)。注意 lightbox.js 的触屏滑动/点击关闭事件绑定的就是该 `img` 元素(lightbox.js:76, 87-93),改造后需保证事件仍绑定到新 `<picture>` 内的实际展示元素,避免交互失效。

## 5. 数据模型

无 schema 变更。photos 表结构不变,WebP 文件是磁盘上的附加衍生物,不入库。

## 6. 错误处理

- 导入单张失败:catch 后记录 `{ file, error }`,继续处理其余文件;失败文件留在 `import/<标题>/`。
- 数据库写入失败:回滚占位行,清理已生成的 thumb/medium/webp。
- 相册标题目录为空、无可导入图片:跳过。
- 轮询周期内的扫描异常:捕获并记录,不崩溃主进程。
- WebP 生成失败:回退(仅保留 JPEG),不影响导入/上传成功。
- 相册标题解析语义:以 `data/import/<标题>/` 的目录名做**精确匹配**(区分大小写)查找相册,不存在则创建;若存在多个同名相册,取最早创建的(id 最小)。目录名先 `.trim()`,与后台创建相册时的去空格行为一致。importer 自动创建的相册无描述、无访问密码(明确默认,可在后台后续编辑)。归档目录名与导入目录名保持一致(原样 round-trip)。
- 删除清理:照片/相册删除时,`deletePhoto`(photos.js)与 `removeAlbumFiles`(fsx.js)须一并清理同 id 的 `.webp` 衍生物(thumb-webp / medium-webp),避免残留孤儿文件。

## 7. 测试

- `savePhotoFromFile`:从磁盘路径导入,验证 DB 行、原图位置、thumb/medium/webp 均生成、EXIF 提取。
- importer `scanOnce`:
  - 子目录名创建相册(不存在时)。
  - 新图片入库并归档到 `done/`。
  - 稳定性保护:大小仍在变化的文件不处理。
  - 非法文件跳过并记录失败。
  - `done/` 目录被排除在扫描之外,不会把归档副本当相册标题反复重导入。
  - 归档时序:导入成功后 `done/<标题>/` 存在副本,源文件已移入 uploads;导入失败时 `done/` 副本被清理、源文件留在原处。
- 文件服务:`.webp` 返回正确 Content-Type;`.jpg` 行为不变。
- 上传回归:`POST /api/admin/albums/:id/photos` 仍然生成 webp 且行为不变。

## 8. 部署与文档

- README 增加「热文件夹导入」章节:目录约定、导入流程、`.env` 新变量(`IMPORT_INTERVAL`、`IMPORT_CONCURRENCY`、`IMPORT_ENABLED`)。
- 说明 WebP 自动优先、原图下载不变。

## 9. 不做的事(YAGNI)

- 不做导入子任务队列/持久化任务表(内存状态足够)。
- 不做 AVIF(兼容性不如 WebP,且 WebP 已满足提速目标)。
- 不改原图编码/压缩。
- 不引入 CDN(超出代码范围,可在部署文档中提示)。
- 不为旧照片批量补生成 WebP(新生成即含 WebP;如需可后续加一次脚本)。
