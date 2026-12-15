import { $, api } from './api.js';
import { icon } from './icons.js';
import { esc } from './utils.js';

function tokenize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/rust[-_\s]?acs/g, 'rust acs')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function cleanSubtitle(brandName, subtitle) {
  const cleanName = String(brandName || '').trim();
  const cleanSubtitle = String(subtitle || '').trim();
  if (!cleanSubtitle) return '';

  const nameTokens = new Set(tokenize(cleanName));
  const sharesToken = tokenize(cleanSubtitle).some((token) => nameTokens.has(token));
  return sharesToken ? '' : cleanSubtitle;
}

export async function syncBranding() {
  const settings = await api('/api/settings');
  const brandName = String(settings.brand_name || 'Rust-ACS').trim();
  const brandSubtitle = cleanSubtitle(brandName, settings.brand_subtitle);

  const title = $('#brandTitle');
  const subtitle = $('#brandSubtitle');
  const loginTitle = $('#loginTitle');
  const loginSub = $('#loginSub');

  if (title) title.textContent = brandName;
  if (subtitle) subtitle.textContent = brandSubtitle || 'Panel administrasi';
  if (loginTitle) loginTitle.textContent = `Masuk ${brandName}`;
  if (loginSub) loginSub.textContent = brandSubtitle || 'Panel administrasi';

  document.title = brandName;
}

function setOrbContent(selector, html) {
  const el = $(selector);
  if (el) el.innerHTML = html;
}

export function applyLogo() {
  fetch('/api/logo')
    .then((response) => {
      if (!response.ok) return;
      const url = '/api/logo?v=' + Date.now();
      const image = `<img src="${esc(url)}" alt="" class="logo-img">`;
      setOrbContent('#brandOrb', image);
      setOrbContent('#loginOrb', image);

      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = url;
    })
    .catch(() => {});
}

export function resetLogoVisual() {
  const bolt = icon('zap', 'icon-lg');
  setOrbContent('#brandOrb', bolt);
  setOrbContent('#loginOrb', bolt);

  const link = document.querySelector("link[rel~='icon']");
  if (link) link.remove();
}
