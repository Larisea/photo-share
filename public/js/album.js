import { api, escapeHtml } from './common.js';
import { createLightbox } from './lightbox.js';

const albumId = Number(location.pathname.split('/').pop());
const photosEl = document.getElementById('photos');
const loading = document.getElementById('loading');
const empty = document.getElementById('empty');
const errorBox = document.getElementById('error');

const lightbox = createLightbox();
let photos = [];

function photoTile(photo, index) {
  const label = [photo.exif?.dateTaken, photo.exif?.camera].filter(Boolean).join(' · ');
  const webpSource = photo.thumbWebp
    ? `<source type="image/webp" srcset="${photo.thumbWebp}" />`
    : '';
  return `
    <button class="tile" data-index="${index}" style="animation-delay:${Math.min(index * 30, 500)}ms">
      <picture>
        ${webpSource}
        <img src="${photo.thumb}" alt="${escapeHtml(photo.originalName)}" loading="lazy" />
      </picture>
      <span class="hover-info">${escapeHtml(label || photo.originalName)}</span>
    </button>`;
}

function showGate() {
  const gate = document.getElementById('gate');
  gate.classList.add('show');
  return new Promise((resolve) => {
    document.getElementById('gate-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = document.getElementById('gate-error');
      errEl.textContent = '';
      const input = document.getElementById('gate-password');
      try {
        await api(`/api/albums/${albumId}/auth`, {
          method: 'POST',
          body: { password: input.value },
        });
        gate.classList.remove('show');
        resolve(true);
      } catch (err) {
        errEl.textContent = err.message;
      }
    });
  });
}

async function load() {
  try {
    const { album } = await api(`/api/albums/${albumId}`);
    document.title = `${album.title} · SharePhotos`;
    document.getElementById('album-title').textContent = album.title;
    document.getElementById('album-desc').textContent = album.description || '';
    document.getElementById('album-count').textContent = `${album.photoCount} 张照片`;

    if (album.locked) {
      const ok = await showGate();
      if (!ok) return;
    }

    const { photos: list } = await api(`/api/albums/${albumId}/photos`);
    photos = list;
    loading.hidden = true;

    if (!photos.length) {
      empty.hidden = false;
      return;
    }
    photosEl.innerHTML = photos.map(photoTile).join('');
    photosEl.querySelectorAll('.tile').forEach((tile) => {
      tile.addEventListener('click', () => {
        lightbox.open(photos, Number(tile.dataset.index));
      });
    });
  } catch (err) {
    loading.hidden = true;
    errorBox.hidden = false;
    document.getElementById('error-msg').textContent = err.message;
  }
}

load();
