import { api, escapeHtml, lockSvg } from './common.js';

const grid = document.getElementById('grid');
const loading = document.getElementById('loading');
const empty = document.getElementById('empty');
const errorBox = document.getElementById('error');

function albumCard(album, index) {
  const cover = album.cover
    ? `<img src="${album.cover}" alt="${escapeHtml(album.title)}" loading="lazy" />`
    : `<div class="no-cover">${escapeHtml(album.title.slice(0, 2) || '相')}</div>`;
  const lock = album.hasPassword ? `<span class="lock-badge">${lockSvg()}</span>` : '';
  return `
    <article class="album-card" style="animation-delay:${Math.min(index * 60, 600)}ms">
      <a class="frame" href="/album/${album.id}">
        ${cover}${lock}
      </a>
      <div class="card-body">
        <h3>${escapeHtml(album.title)}</h3>
        ${album.description ? `<p class="desc">${escapeHtml(album.description)}</p>` : ''}
        <div class="counts mono">${album.photoCount} 张${album.hasPassword ? ' · 需要密码' : ''}</div>
      </div>
    </article>`;
}

async function load() {
  try {
    const { albums } = await api('/api/albums');
    loading.hidden = true;
    if (!albums.length) {
      empty.hidden = false;
      return;
    }
    grid.innerHTML = albums.map(albumCard).join('');
  } catch (err) {
    loading.hidden = true;
    errorBox.hidden = false;
    document.getElementById('error-msg').textContent = err.message;
  }
}

load();
