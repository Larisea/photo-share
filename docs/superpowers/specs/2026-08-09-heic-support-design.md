# HEIC/HEIF 支持(解码转存 JPEG) 设计文档

**日期:** 2026-08-09
**状态:** 已批准

## 1. 背景与目标

iPhone/新设备拍摄的照片常为 HEIC/HEIF 格式。当前 SharePhotos 仅接受 jpg/png/webp/gif,HEIC 上传会因 sharp 无法解析元数据而被判定为非图片拒绝。

目标是让网页上传与热文件夹导入都接受 `.heic/.heif` 文件:**解码后转存为 JPEG 原图**,缩略图/中图/WebP/浏览/下载全走现有流水线,前端零改动。

## 2. 需求总结

- 网页上传(`POST /api/admin/albums/:id/photos`)接受 `.heic/.heif`。
- 热文件夹导入接受 `.heic/.heif`,归档目录 `done/<标题>/` 保留**原始 HEIC**(可回溯)。
- HEIC 解码为 JPEG 作为原图存储(mime=`image/jpeg`,扩展名 `.jpg`),后续 derivative 生成、浏览、下载全部复用现有逻辑。
- 转换后的 JPEG 携带 EXIF(拍摄时间/相机等),现有 `extractExif(finalOriginal)` 逻辑不变。
- 失败处理与现有非图片一致:上传单张返回 `ok:false`;导入计 `failed` 并保留原文件待重试。
- 不做批量回填(此前从未支持 HEIC,系统中不存在存量 HEIC)。

## 3. 技术选型

- **heic-convert**(WASM libheif):纯 JS 解码,零原生编译,`npm install` 即可,契合本项目"服务器零构建步骤"的部署方式。
- 不使用重编译 sharp + libheif(服务器需编译工具链,部署复杂)。
- 不调用系统命令行工具(heif-convert/ffmpeg,需额外系统依赖)。

## 4. 架构与文件改动

```
src/
├─ utils/heic.js        # 新增:HEIC 检测 + 解码转 JPEG
├─ services/photos.js   # savePhotoFromFile 增加 HEIC 分支
├─ services/importer.js # IMAGE_EXT 增加 .heic/.heif
└─ utils/image.js       # ALLOWED_MIME/extFromMime 增加 heic/heif(一致性)
package.json            # + heic-convert、libheif-js(prod);piexifjs 移至 dependencies
test/
├─ fixtures.js          # 有效 HEIC fixture(几 KB)
├─ heic.test.js         # 新增:检测/解码/拒收测试
└─ importer.test.js     # 追加:heic 导入
```

### 4.1 utils/heic.js

```js
export function isHeicFile(filePath) {
  // 1) 扩展名匹配 .heic/.heif(大小写不敏感)
  // 2) magic bytes:读取前 12 字节,bytes 4-8 == 'ftyp',major_brand ∈ {heic,heix,hevc,hevx,mif1,msf1}
  // 任一命中即为 HEIC(先扩展名,后内容)
}

export async function convertHeicToJpeg(srcPath, outPath, maxPixels = MAX_HEIC_PIXELS) {
  // 1) 用 libheif-js 解析容器读取宽高(便宜,不解码像素),超过 1 亿像素(默认)则拒绝
  // 2) heic-convert convert({ buffer, format: 'JPEG', quality: 0.9 }) 解码为 JPEG
  // 3) 多图/序列(convertAll)取首帧
  // 4) exifr 读源 EXIF → piexifjs 回写(失败则跳过,不阻断)
  // 5) 写出到 outPath;解码/预算失败抛错(由调用方按非图片处理)
}
```

检测要点:优先按扩展名(便宜);扩展名不符但内容为 HEIC 时按 magic bytes 兜底。反之扩展名为 heic 但内容损坏时,解码步骤自然失败。

### 4.2 photos.js savePhotoFromFile 分支

当前流程:`analyzeImage(sharp)` → INSERT → generateDerivatives → rename 原图入 uploads → extractExif → UPDATE。

HEIC 分支(在 analyzeImage 之前):

```js
let sourcePath = filePath;
let workName = originalName;
if (isHeicFile(filePath)) {
  const decoded = path.join(config.tmpDir, `${crypto.randomUUID()}.jpg`);
  await convertHeicToJpeg(filePath, decoded);   // 失败抛错 → 按非图片处理
  sourcePath = decoded;
  workName = originalName.replace(/\.(heic|heif)$/i, '.jpg');
}
```

- 之后整条现有流水线改为基于 `sourcePath` 与 `workName`:`analyzeImage`、`INSERT` 时的 `fs.statSync(filePath)`、generateDerivatives、rename 全部针对**解码后的 JPEG**(而非原始 HEIC)。
- 成功后 **删除原始 HEIC 源文件**(`safeUnlink(filePath)` 置于成功路径末尾、try 块之外,失败回滚不触碰源文件),保证:
  - 上传路径:multer 临时文件被清理,不残留。
  - 导入路径:HEIC 源文件被"消费",与现有"源文件移出 import 目录"契约一致,**避免下次扫描重复导入**。
- 失败回滚:清理已生成的衍生物与 DB 行,并清理解码产生的临时 JPEG;原始 HEIC 保留(导入可重试)。
- `original_name` 后缀改写为 `.jpg`,避免下载文件名与内容不符。

### 4.3 EXIF 保留

heic-convert 输出 JPEG 走 `jpeg-js`,会丢弃元数据,因此 **exifr + piexifjs 回写是主路径**(而非兜底):

- `convertHeicToJpeg` 内部:用 `exifr.parse(srcPath)` 读取 HEIC 的 EXIF → 以 `piexifjs` 写入解码后的 JPEG,**在函数返回前完成**,保证后续 `extractExif(finalOriginal)` 直接读到。
- `piexifjs` 从 devDependencies 移到 dependencies。
- 无 EXIF 或回写失败时降级:DB 的 `exif_data` 可为空,浏览仍可用(与现有无 EXIF 图片行为一致),不阻断导入。

### 4.4 热文件夹 importer

- `IMAGE_EXT` 增加 `.heic`、`.heif`。
- 现有"先复制到 `done/<标题>/` 再调用 savePhotoFromFile"时序不变;done/ 存档的就是原始 HEIC。
- 稳定性检查(两次扫描间大小一致才处理)同样适用于 HEIC,避免拷贝一半即解码。

### 4.5 一致性补充

- `src/utils/image.js`:`ALLOWED_MIME` 增加 `image/heic`、`image/heif`;`extFromMime` 增加映射(实际入库前已转为 jpg,映射主要用于显式兜底)。
- `analyzeImage` 不处理 HEIC(sharp 不支持),HEIC 检测/解码必须先于 analyzeImage 完成。

## 5. 数据模型

无 schema 变更。HEIC 入库后 mime 即 `image/jpeg`、filename `<id>.jpg`,与普通 JPEG 完全同构;现有 `files.js`、`public.js`、webp 逻辑无需任何改动。

## 6. 错误处理

- 解码失败(损坏/非真正 HEIC/受保护文件):`convertHeicToJpeg` 抛错 → `savePhotoFromFile` 按非图片抛 400,上传返回 `ok:false`,导入计 `failed` 并保留原文件。
- 解码产物临时文件:失败时清理,成功后不再保留。
- 原始 HEIC 源:**仅导入路径**在失败时保留(可重试);上传路径的 multer 临时文件由路由 catch 无条件清理(admin-photos.js 现有逻辑),成功路径由 savePhotoFromFile 删除。

## 7. 测试

- `isHeicFile`:扩展名命中、magic bytes 命中(合成 `ftypheic` 头)、两者皆非时 false。
- 损坏 HEIC(`foo.heic` 内容非图片):解码抛错,上传 `ok:false`;导入计 failed 且原文件保留。
- 有效 HEIC fixture:解码后生成 jpg 原图 + thumb/medium/webp 衍生物;DB mime=`image/jpeg`;EXIF(如有)入库。
- 导入路径:heic 文件入库、done/ 存档为 HEIC、源文件被消费(import 目录清空)。
- 上传回归:jpg/png/webp/gif 行为不变。
- fixture 获取:heic-convert 仅解码、仓库内无 HEIC 编码器,需用外部工具(`heif-enc`/ffmpeg/macOS `sips`)或**用户提供的一枚 iPhone 实拍 HEIC** 生成 fixture。测试将 fixture 路径作为输入;解码/导入相关测试在 fixture 就位前视为阻塞,`ftypheic` magic-bytes 合成检测测试不受影响。

## 8. 部署与文档

- README「上传」相关说明增加 HEIC 支持一句。
- 无新环境变量;无新增原生依赖,`npm install` 即可。

## 9. 不做的事(YAGNI)

- 不做 AVIF。
- 不做"保留 HEIC 为原图"或按相册切换存储策略(已决定统一转 JPEG)。
- 不做存量 HEIC 批量回填(此前未支持,无存量)。
- 不做前端侧解码(服务端统一处理,前端零改动)。
