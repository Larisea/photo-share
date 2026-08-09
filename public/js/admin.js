import { api, escapeHtml, toast, lockSvg } from './common.js';

const views = {
  login: document.getElementById('view-login'),
  dashboard: document.getElementById('view-dashboard'),
  album: document.getElementById('view-album'),
};

let albums = [];
let currentAlbum = null;
let photos = [];

function show(name) {
  for (const [k, el] of Object.entries(views)) el.hidden = k !== name;
}

async function checkAuth() {
  try {
    await api('/api/admin/auth/me');
    return true;
  } catch {
    return false;
  }
}

/* ---------- Login ---------- */
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('login-error');
  errEl.textContent = '';
  try {
    await api('/api/admin/auth/login', {
      method: 'POST',
      body: {
        username: document.getElementById('username').value,
        password: document.getElementById('password').value,
      },
    });
    await renderDashboard();
    startImportPolling();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

/* ---------- Dashboard ---------- */
async function renderDashboard() {
  const data = await api('/api/admin/albums');
  albums = data.albums;
  document.getElementById('dash-sub').textContent = `共 ${albums.length} 个相册`;
  document.getElementById('dash-empty').hidden = albums.length > 0;

  const list = document.getElementById('album-list');
  list.innerHTML = albums
    .map(
      (a) => `
      <div class="admin-item">
        ${a.cover ? `<img class="thumb" src="${a.cover}" alt="" />` : `<div class="thumb" style="display:grid;place-items:center;color:var(--muted)">∅</div>`}
        <div class="info">
          <h4>${escapeHtml(a.title)}${a.hasPassword ? ` <span style="color:var(--accent)">${lockSvg().replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px"')}</span>` : ''}</h4>
          <div class="sub mono">${a.photoCount} 张照片 · ID ${a.id}</div>
          ${a.description ? `<div class="sub">${escapeHtml(a.description)}</div>` : ''}
        </div>
        <div class="actions">
          <button class="btn small" data-open="${a.id}">管理</button>
          <button class="btn small" data-edit="${a.id}">编辑</button>
          <button class="btn small danger" data-del="${a.id}" style="border-color:var(--accent);color:var(--accent)">删除</button>
        </div>
      </div>`
    )
    .join('');

  list.querySelectorAll('[data-open]').forEach((b) =>
    b.addEventListener('click', () => openAlbum(Number(b.dataset.open)))
  );
  list.querySelectorAll('[data-edit]').forEach((b) =>
    b.addEventListener('click', () => openAlbumDialog(Number(b.dataset.edit)))
  );
  list.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      const id = Number(b.dataset.del);
      const album = albums.find((a) => a.id === id);
      if (!confirm(`确定删除相册「${album.title}」及其全部照片?此操作不可恢复。`)) return;
      try {
        await api(`/api/admin/albums/${id}`, { method: 'DELETE' });
        toast('相册已删除');
        await renderDashboard();
      } catch (err) {
        toast(err.message);
      }
    })
  );
}

/* ---------- Album dialog ---------- */
let editingAlbumId = null;
const dialog = document.getElementById('dialog-album');

function openAlbumDialog(id = null) {
  editingAlbumId = id;
  const album = id ? albums.find((a) => a.id === id) : null;
  document.getElementById('album-dialog-title').textContent = album ? '编辑相册' : '新建相册';
  document.getElementById('a-title').value = album?.title || '';
  document.getElementById('a-desc').value = album?.description || '';
  document.getElementById('a-pass').value = '';
  document.getElementById('album-form-error').textContent = '';
  dialog.classList.add('show');
}

document.getElementById('btn-new-album').addEventListener('click', () => openAlbumDialog());
document.getElementById('album-cancel').addEventListener('click', () => dialog.classList.remove('show'));
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.classList.remove('show');
});

document.getElementById('album-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('album-form-error');
  errEl.textContent = '';
  const body = {
    title: document.getElementById('a-title').value.trim(),
    description: document.getElementById('a-desc').value.trim(),
    accessPassword: document.getElementById('a-pass').value || '',
  };
  try {
    if (editingAlbumId) {
      await api(`/api/admin/albums/${editingAlbumId}`, { method: 'PUT', body });
      toast('已保存');
    } else {
      const res = await api('/api/admin/albums', { method: 'POST', body });
      await openAlbum(res.album.id);
      toast('相册已创建');
    }
    dialog.classList.remove('show');
    await renderDashboard();
  } catch (err) {
    errEl.textContent = err.message;
  }
});

/* ---------- Album manager ---------- */
async function openAlbum(id) {
  currentAlbum = albums.find((a) => a.id === id);
  if (!currentAlbum) {
    const res = await api(`/api/admin/albums/${id}`);
    currentAlbum = res.album;
  }
  document.getElementById('mgr-title').textContent = currentAlbum.title;
  document.getElementById('mgr-sub').textContent =
    `${currentAlbum.photoCount} 张照片${currentAlbum.hasPassword ? ' · 已加锁' : ''}`;
  show('album');
  await loadPhotos();
}

document.getElementById('btn-back').addEventListener('click', (e) => {
  e.preventDefault();
  show('dashboard');
});
document.getElementById('btn-edit-info').addEventListener('click', () => openAlbumDialog(currentAlbum.id));

async function loadPhotos() {
  const { photos: list } = await api(`/api/albums/${currentAlbum.id}/photos`);
  photos = list;
  const el = document.getElementById('photo-manage');
  document.getElementById('pm-empty').hidden = photos.length > 0;
  el.innerHTML = photos
    .map(
      (p, i) => `
      <div class="pm-item">
        <img src="${p.thumb}" alt="${escapeHtml(p.originalName)}" loading="lazy" />
        <div class="pm-menu">
          <button data-cover="${p.id}" ${p.id === currentAlbum.coverPhotoId ? 'disabled' : ''}>设封面</button>
          <button data-delp="${p.id}" class="danger">删除</button>
        </div>
      </div>`
    )
    .join('');

  el.querySelectorAll('[data-cover]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const res = await api(`/api/admin/albums/${currentAlbum.id}/cover`, {
          method: 'PUT',
          body: { photoId: Number(b.dataset.cover) },
        });
        currentAlbum = res.album;
        toast('已设为封面');
        loadPhotos();
      } catch (err) {
        toast(err.message);
      }
    })
  );

  el.querySelectorAll('[data-delp]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm('删除这张照片?')) return;
      try {
        await api(`/api/admin/photos/${b.dataset.delp}`, { method: 'DELETE' });
        toast('照片已删除');
        loadPhotos();
        renderDashboard();
      } catch (err) {
        toast(err.message);
      }
    })
  );
}

/* ---------- Upload ---------- */
const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const uploadList = document.getElementById('upload-list');
const progress = document.getElementById('upload-progress');
let uploading = false;

dropzone.addEventListener('click', () => fileInput.click());
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('drag');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag');
  uploadFiles(e.dataTransfer.files);
});
fileInput.addEventListener('change', () => {
  uploadFiles(fileInput.files);
  fileInput.value = '';
});

function setUploading(active) {
  dropzone.classList.toggle('disabled', active);
  dropzone.style.pointerEvents = active ? 'none' : '';
  progress.hidden = !active;
  progress.value = 0;
}

function uploadFiles(files) {
  const imageFiles = [...files].filter(
    (f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name || '')
  );
  if (!imageFiles.length) {
    toast('请选择图片文件');
    return;
  }
  if (uploading) return;
  uploading = true;
  setUploading(true);

  uploadList.innerHTML = '';
  const rows = imageFiles.map((f) => {
    const row = document.createElement('div');
    row.className = 'upload-item';
    row.innerHTML = `<span>${escapeHtml(f.name)}</span><span class="status">等待中</span>`;
    uploadList.appendChild(row);
    return { row, file: f };
  });

  const UPLOAD_CHUNK = 5;
  const total = rows.length;
  let done = 0;
  let failed = 0;

  (async () => {
    for (let start = 0; start < total; start += UPLOAD_CHUNK) {
      const chunk = rows.slice(start, start + UPLOAD_CHUNK);
      const fd = new FormData();
      chunk.forEach(({ file }) => fd.append('photos', file));
      chunk.forEach(({ row }) => {
        row.querySelector('.status').textContent = '上传中';
      });

      await new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `/api/admin/albums/${currentAlbum.id}/photos`);
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) {
            progress.value = ((start + (e.loaded / e.total) * chunk.length) / total) * 100;
          }
        };
        xhr.onload = () => {
          if (xhr.status === 401) {
            toast('登录已过期,请重新登录');
            show('login');
            return resolve();
          }
          let results = [];
          try {
            results = JSON.parse(xhr.responseText).results;
          } catch {
            results = [];
          }
          results.forEach((r, i) => {
            const status = chunk[i]?.row.querySelector('.status');
            if (!status) return;
            if (r?.ok) {
              status.textContent = '✓';
              status.classList.add('ok');
              done++;
            } else {
              status.textContent = '失败';
              status.classList.add('fail');
              failed++;
            }
          });
          resolve();
        };
        xhr.onerror = () => {
          chunk.forEach(({ row }) => {
            row.querySelector('.status').textContent = '失败';
            row.querySelector('.status').classList.add('fail');
          });
          failed += chunk.length;
          resolve();
        };
        xhr.send(fd);
      });
    }

    uploading = false;
    setUploading(false);
    progress.value = 100;
    toast(`上传完成:${done} 成功${failed ? `,${failed} 失败` : ''}`);
    await loadPhotos();
    await renderDashboard();
  })();
}

/* ---------- Import status ---------- */
async function renderImportStatus() {
  try {
    const data = await api('/api/admin/import/status');
    const dirEl = document.getElementById('imp-dir');
    const stateEl = document.getElementById('imp-state');
    const resEl = document.getElementById('imp-results');
    if (!dirEl) return;
    dirEl.textContent = data.importDir;
    stateEl.textContent =
      `${data.enabled ? '自动扫描中' : '已关闭'} · ${data.running ? '正在扫描' : '空闲'} · 上次扫描 ${data.lastScanAt ? new Date(data.lastScanAt).toLocaleTimeString() : '—'}`;
    resEl.innerHTML = (data.results || [])
      .map((r) => `「${escapeHtml(r.title)}」新增 ${r.added},失败 ${r.failed}`)
      .join('<br/>') || '暂无导入记录';
    if (data.lastError) {
      resEl.innerHTML += `<div class="sub">扫描异常:${escapeHtml(data.lastError)}</div>`;
    }
  } catch {
    /* ignore polling errors */
  }
}

function startImportPolling() {
  renderImportStatus();
  setInterval(renderImportStatus, 5000);
}

/* ---------- Boot ---------- */
(async () => {
  const authed = await checkAuth();
  if (authed) {
    await renderDashboard();
    show('dashboard');
    startImportPolling();
  } else {
    show('login');
  }
})();
