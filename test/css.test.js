import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cssPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../public/css/style.css'
);
const css = fs.readFileSync(cssPath, 'utf8');

test('overlay must not block page input when hidden', () => {
  const overlayBlock = css.slice(css.indexOf('.overlay {'), css.indexOf('.overlay.show'));
  assert.match(overlayBlock, /pointer-events:\s*none/, '.overlay 隐藏时必须 pointer-events: none');
  assert.match(overlayBlock, /opacity:\s*0/, '.overlay 隐藏时必须透明');
});

test('overlay.show must restore pointer events', () => {
  const showBlock = css.slice(css.indexOf('.overlay.show'), css.indexOf('.gate-card {'));
  assert.match(showBlock, /pointer-events:\s*auto/, '.overlay.show 必须恢复 pointer-events');
});

test('fullscreen fixed overlays must not intercept clicks when hidden', () => {
  assert.match(
    css,
    /\.grain::before\s*\{[^}]*pointer-events:\s*none/s,
    'grain 遮罩不得拦截点击'
  );
  assert.match(
    css,
    /\.lightbox\s*\{[^}]*pointer-events:\s*none/s,
    'lightbox 隐藏时不得拦截点击'
  );
});
