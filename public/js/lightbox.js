import { escapeHtml } from './common.js';

export function createLightbox({ onNavigate } = {}) {
  const root = document.getElementById('lightbox');
  const img = document.getElementById('lb-img');
  const counter = document.getElementById('lb-counter');
  const title = document.getElementById('lb-title');
  const nameEl = document.getElementById('lb-name');
  const download = document.getElementById('lb-download');
  const exifEl = document.getElementById('lb-exif');
  const closeBtn = document.getElementById('lb-close');
  const prevBtn = document.getElementById('lb-prev');
  const nextBtn = document.getElementById('lb-next');

  let photos = [];
  let index = 0;

  function render() {
    const photo = photos[index];
    if (!photo) return;
    const source = document.getElementById('lb-source');
    if (source) source.srcset = photo.mediumWebp || '';
    img.src = photo.medium;
    img.alt = photo.originalName;
    counter.textContent = `${index + 1} / ${photos.length}`;
    title.textContent = `第 ${index + 1} 张`;
    nameEl.textContent = photo.originalName;
    download.href = photo.original;
    download.setAttribute('download', photo.originalName);

    const rows = [];
    const e = photo.exif || {};
    rows.push(['拍摄时间', format(e.dateTaken)]);
    rows.push(['相机', e.camera || '—']);
    rows.push(['镜头', e.lens || '—']);
    rows.push(['焦距', e.focalLength ? `${e.focalLength} mm` : '—']);
    rows.push(['光圈', e.aperture ? `f/${e.aperture}` : '—']);
    rows.push(['快门', e.shutterSpeed ? `${e.shutterSpeed}s` : '—']);
    rows.push(['ISO', e.iso || '—']);
    rows.push(['尺寸', `${photo.width} × ${photo.height}`]);
    rows.push(['大小', size(photo.size)]);
    if (e.gps) {
      rows.push(['坐标', `${e.gps.latitude.toFixed(5)}, ${e.gps.longitude.toFixed(5)}`]);
    }
    exifEl.innerHTML = rows
      .map(
        ([k, v]) =>
          `<li><span>${escapeHtml(k)}</span><span>${escapeHtml(String(v))}</span></li>`
      )
      .join('');
  }

  function open(list, startIndex = 0) {
    photos = list;
    index = startIndex;
    root.classList.add('show');
    document.body.style.overflow = 'hidden';
    render();
  }

  function close() {
    root.classList.remove('show');
    document.body.style.overflow = '';
  }

  function go(delta) {
    if (!photos.length) return;
    index = (index + delta + photos.length) % photos.length;
    render();
    if (onNavigate) onNavigate(index);
  }

  closeBtn.addEventListener('click', close);
  prevBtn.addEventListener('click', () => go(-1));
  nextBtn.addEventListener('click', () => go(1));

  root.addEventListener('click', (e) => {
    if (e.target === root || e.target === img) close();
  });

  document.addEventListener('keydown', (e) => {
    if (!root.classList.contains('show')) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(-1);
    else if (e.key === 'ArrowRight') go(1);
  });

  let touchX = 0;
  img.addEventListener('touchstart', (e) => {
    touchX = e.touches[0].clientX;
  });
  img.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
  });

  return { open, close, go };
}

function format(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function size(bytes) {
  if (!bytes && bytes !== 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
