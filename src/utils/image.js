import sharp from 'sharp';

export const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif']);

export function extFromMime(mime) {
  const map = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/heic': 'heic',
    'image/heif': 'heif',
  };
  return map[mime] || 'jpg';
}

export async function analyzeImage(filePath) {
  const meta = await sharp(filePath, { failOn: 'error' }).metadata();
  return {
    width: meta.width,
    height: meta.height,
    mime: meta.format ? `image/${meta.format}` : 'image/jpeg',
    isAnimated: meta.pages && meta.pages > 1,
  };
}

export async function generateDerivatives(filePath, { thumbPath, mediumPath, thumbWebpPath, mediumWebpPath }) {
  await sharp(filePath, { failOn: 'error', animated: false })
    .rotate()
    .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
    .jpeg({ quality: 80, mozjpeg: true })
    .toFile(thumbPath);

  await sharp(filePath, { failOn: 'error', animated: false })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 85, mozjpeg: true })
    .toFile(mediumPath);

  if (thumbWebpPath) {
    try {
      await sharp(filePath, { failOn: 'error', animated: false })
        .rotate()
        .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toFile(thumbWebpPath);
    } catch {
      // keep jpeg only
    }
  }
  if (mediumWebpPath) {
    try {
      await sharp(filePath, { failOn: 'error', animated: false })
        .rotate()
        .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 90 })
        .toFile(mediumWebpPath);
    } catch {
      // keep jpeg only
    }
  }
}
