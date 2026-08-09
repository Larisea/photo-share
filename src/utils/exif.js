import exifr from 'exifr';

export async function extractExif(filePath) {
  try {
    const data = await exifr.parse(filePath, {
      pick: [
        'Make',
        'Model',
        'LensModel',
        'FocalLength',
        'FNumber',
        'ISO',
        'ExposureTime',
        'DateTimeOriginal',
        'CreateDate',
        'latitude',
        'longitude',
      ],
    });
    if (!data) return null;

    const result = {};
    if (data.Make || data.Model) {
      result.camera = [data.Make, data.Model].filter(Boolean).join(' ');
    }
    if (data.LensModel) result.lens = data.LensModel;
    if (data.FocalLength) result.focalLength = data.FocalLength;
    if (data.FNumber) result.aperture = data.FNumber;
    if (data.ISO) result.iso = data.ISO;
    if (data.ExposureTime) result.shutterSpeed = data.ExposureTime;

    const date = data.DateTimeOriginal || data.CreateDate;
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      result.dateTaken = date.toISOString();
    }

    if (typeof data.latitude === 'number' && typeof data.longitude === 'number') {
      result.gps = {
        latitude: data.latitude,
        longitude: data.longitude,
      };
    }

    return Object.keys(result).length ? result : null;
  } catch {
    return null;
  }
}
