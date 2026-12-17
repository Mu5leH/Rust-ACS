import { $, api, toast } from '../core/api.js';
import { checkAuth } from '../core/auth.js';
import { applyLogo, resetLogoVisual, syncBranding } from '../core/branding.js';
import { refresh } from '../core/actions.js';
import {
  findVendorProfile,
  populateVendorDialog,
  readVendorDialog,
} from '../core/vendor-ui.js';

function fieldValue(selector, fallback = '') {
  const el = $(selector);
  return el ? el.value : fallback;
}

function isChecked(selector) {
  const el = $(selector);
  return el ? Boolean(el.checked) : false;
}

function normalizeInterval(rawValue) {
  const parsed = parseInt(rawValue || '60', 10);
  return Number.isFinite(parsed) ? Math.max(30, parsed) : 60;
}

const LOGO_MAX_DIMENSION = 256;

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function optimizeLogoFile(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Gagal membaca gambar logo'));
      img.src = objectUrl;
    });

    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (!width || !height) throw new Error('Dimensi logo tidak valid');

    const scale = Math.min(1, LOGO_MAX_DIMENSION / Math.max(width, height));
    const targetWidth = Math.max(1, Math.round(width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan logo');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (file.type === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetWidth, targetHeight);
    }
    ctx.drawImage(image, 0, 0, targetWidth, targetHeight);

    let blob = await canvasToBlob(canvas, 'image/webp', 0.9);
    if (!blob || blob.type !== 'image/webp') {
      blob = await canvasToBlob(canvas, 'image/png');
    }
    if (!blob) throw new Error('Gagal mengompres logo');
    return blob;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function saveSettings() {
  const interval = normalizeInterval(fieldValue('#s_inform_int', '60'));
  const rxOptimal = Number(fieldValue('#s_rx_optimal', '-20').trim() || '-20');
  const rxGood = Number(fieldValue('#s_rx_good', '-24').trim() || '-24');
  const rxAlarm = Number(fieldValue('#s_rx_alarm', '-27').trim() || '-27');

  if (![rxOptimal, rxGood, rxAlarm].every(Number.isFinite)
    || !(rxOptimal > rxGood && rxGood > rxAlarm)) {
    toast('Ambang redaman harus berurutan: Optimal > Baik > Kritis (contoh -20 > -24 > -27)', 'error');
    return { ok: false, error: 'Ambang redaman tidak valid' };
  }

  const nbiAuthEnabled = fieldValue('#s_nbi_auth_enabled', 'false');
  const nbiAuthUser = fieldValue('#s_nbi_auth_user', 'acs').trim();
  const nbiAuthPass = fieldValue('#s_nbi_auth_pass', 'acs123').trim();
  const cwmpAuthEnabled = fieldValue('#s_cwmp_auth_enabled', 'false');
  const cwmpAuthUser = fieldValue('#s_cwmp_auth_user', 'acs').trim();
  const cwmpAuthPass = fieldValue('#s_cwmp_auth_pass', 'acs123').trim();
  if (nbiAuthEnabled === 'true' && (!nbiAuthUser || !nbiAuthPass)) {
    toast('Autentikasi NBI aktif: username dan password wajib diisi', 'error');
    return { ok: false, error: 'Kredensial NBI wajib diisi' };
  }
  if (cwmpAuthEnabled === 'true' && (!cwmpAuthUser || !cwmpAuthPass)) {
    toast('Autentikasi CWMP aktif: username dan password wajib diisi', 'error');
    return { ok: false, error: 'Kredensial CWMP wajib diisi' };
  }

  const body = {
    brand_name: fieldValue('#s_brand_name', 'Rust-ACS'),
    brand_subtitle: fieldValue('#s_brand_subtitle', 'Panel administrasi'),
    auth_enabled: fieldValue('#s_auth_enabled', 'false'),
    admin_user: fieldValue('#s_admin_user', 'admin'),
    admin_pass: fieldValue('#s_admin_pass', 'admin123'),
    bulk_superuser_enabled: fieldValue('#s_su_enabled', 'false'),
    bulk_superuser_auto: isChecked('#s_su_auto') ? 'true' : 'false',
    bulk_superuser_target: fieldValue('#s_su_target', 'online'),
    bulk_superuser_user: fieldValue('#s_su_user', ''),
    bulk_superuser_pass: fieldValue('#s_su_pass', ''),
    bulk_user_enabled: fieldValue('#s_ru_enabled', 'false'),
    bulk_user_auto: isChecked('#s_ru_auto') ? 'true' : 'false',
    bulk_user_target: fieldValue('#s_ru_target', 'online'),
    bulk_user_user: fieldValue('#s_ru_user', ''),
    bulk_user_pass: fieldValue('#s_ru_pass', ''),
    bulk_acs_url_enabled: fieldValue('#s_acs_enabled', 'false'),
    bulk_acs_url_auto: isChecked('#s_acs_auto') ? 'true' : 'false',
    bulk_acs_url_target: fieldValue('#s_acs_target', 'online'),
    bulk_acs_url: fieldValue('#s_acs_url', '').trim(),
    bulk_acs_user: fieldValue('#s_acs_user', '').trim(),
    bulk_acs_pass: fieldValue('#s_acs_pass', '').trim(),
    auto_cr_sync_enabled: isChecked('#s_cr_sync') ? 'true' : 'false',
    cr_username: fieldValue('#s_cr_user', 'acs').trim() || 'acs',
    cr_password: fieldValue('#s_cr_pass', 'acs123').trim() || 'acs123',
    auto_ntp_enabled: isChecked('#s_ntp_enabled') ? 'true' : 'false',
    auto_ntp_server: fieldValue('#s_ntp_srv', 'id.pool.ntp.org').trim(),
    auto_refresh_enabled: fieldValue('#s_ar_enabled', 'true'),
    periodic_inform_interval: String(interval),
    auto_refresh_modules: [...document.querySelectorAll('.ar-mod:checked')]
      .map((checkbox) => checkbox.value)
      .join(','),
    rx_optimal_threshold: String(rxOptimal),
    rx_good_threshold: String(rxGood),
    rx_alarm_threshold: String(rxAlarm),
    nbi_auth_enabled: nbiAuthEnabled,
    nbi_auth_user: nbiAuthUser,
    nbi_auth_pass: nbiAuthPass,
    cwmp_auth_enabled: cwmpAuthEnabled,
    cwmp_auth_user: cwmpAuthUser,
    cwmp_auth_pass: cwmpAuthPass,
  };

  const result = await api('/api/settings', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (result.ok) toast('Semua konfigurasi tersimpan');
  else toast(result.error || 'Gagal menyimpan pengaturan', 'error');

  await syncBranding();
  await checkAuth();
  return result;
}

function setBulkButtonState({ enabled, buttonSelector, tagSelector }) {
  const button = $(buttonSelector);
  const tag = $(tagSelector);

  if (button) button.disabled = !enabled;
  if (tag) {
    tag.className = 'tag ' + (enabled ? 'tag-on' : 'tag-warn');
    tag.textContent = enabled ? 'Aktif' : 'Nonaktif';
  }
}

function setBulkResult(selector, text, kind = 'info') {
  const el = $(selector);
  if (!el) return;
  el.textContent = text;
  el.className = 'result-text' + (kind === 'error' ? ' text-danger' : '');
}

function closeVendorDialog() {
  const dialog = $('#vendorDialog');
  if (!dialog) return;
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function openVendorDialog(profileId = '') {
  const dialog = $('#vendorDialog');
  if (!dialog) return;

  const profile = profileId ? findVendorProfile(profileId) : null;
  if (profileId && !profile) {
    toast('Profil vendor tidak ditemukan', 'error');
    return;
  }

  dialog.dataset.editingId = profile?.id || '';
  populateVendorDialog(profile);
  dialog.onclick = (event) => {
    if (event.target === dialog) closeVendorDialog();
  };

  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');

  setTimeout(() => {
    const target = profile ? $('#vf_name') : $('#vf_id');
    if (target) {
      target.focus();
      if (typeof target.select === 'function') target.select();
    }
  }, 30);
}

function setVendorDialogError(message) {
  const errorEl = $('#vendorDialogError');
  if (errorEl) errorEl.textContent = message || '';
}

export const settingsActions = {
  'set-inform-interval': (el) => {
    const input = $('#s_inform_int');
    if (input) input.value = el.dataset.seconds || '60';
  },

  'save-settings': async () => {
    await saveSettings();
  },

  'set-settings-tab': (el) => {
    const root = el.closest('.settings-shell');
    const tab = el.dataset.settingsTab;
    if (!root || !tab) return;

    root.querySelectorAll('.settings-nav-item').forEach((button) => {
      const active = button.dataset.settingsTab === tab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });

    root.querySelectorAll('[data-settings-panel]').forEach((panel) => {
      const active = panel.dataset.settingsPanel === tab;
      panel.classList.toggle('active', active);
      panel.hidden = !active;
    });

    try {
      sessionStorage.setItem('rustacs.settings.tab', tab);
    } catch (_) {}
  },

  'set-bulk-role': (el) => {
    const section = el.closest('[data-bulk-account]');
    const role = el.dataset.bulkRoleBtn === 'user' ? 'user' : 'super';
    if (!section) return;

    section.querySelectorAll('[data-bulk-role-btn]').forEach((button) => {
      const active = button.dataset.bulkRoleBtn === role;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });

    section.querySelectorAll('[data-bulk-panel]').forEach((panel) => {
      const active = panel.dataset.bulkPanel === role;
      panel.hidden = !active;
    });
  },

  'open-vendor-dialog': (el) => {
    openVendorDialog(el.dataset.id || '');
  },

  'close-vendor-dialog': () => {
    closeVendorDialog();
  },

  'save-vendor-profile': async () => {
    const dialog = $('#vendorDialog');
    const editingId = dialog?.dataset.editingId || '';
    const payload = readVendorDialog();

    if (!editingId && !payload.id) {
      setVendorDialogError('ID profil vendor wajib diisi');
      $('#vf_id')?.focus();
      return;
    }
    if (!payload.name) {
      setVendorDialogError('Nama profil vendor wajib diisi');
      $('#vf_name')?.focus();
      return;
    }
    if (editingId) payload.id = editingId;

    setVendorDialogError('');
    const result = await api(
      editingId ? `/api/profiles/${encodeURIComponent(editingId)}` : '/api/profiles',
      {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      }
    );

    if (result.ok) {
      closeVendorDialog();
      toast(editingId
        ? `Profil vendor "${result.profile?.name || payload.name}" diperbarui`
        : `Profil vendor "${result.profile?.name || payload.name}" ditambahkan`);
      await refresh();
    } else {
      setVendorDialogError(result.error || 'Gagal menyimpan profil vendor');
    }
  },

  'delete-vendor-profile': async (el) => {
    const id = el.dataset.id || '';
    const name = el.dataset.name || id;
    if (!id) return;
    if (!confirm(`Hapus profil vendor "${name}" (${id})?\n\nPerangkat yang memakai profil ini akan kembali memakai pencocokan otomatis / profil generic.`)) {
      return;
    }

    const result = await api(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (result.ok) {
      toast(`Profil vendor "${name}" dihapus`);
      await refresh();
    } else {
      toast(result.error || 'Gagal menghapus profil vendor', 'error');
    }
  },

  'upload-logo': async () => {
    const file = $('#logoFile')?.files?.[0];
    if (!file) {
      toast('Pilih file gambar logo terlebih dahulu');
      return;
    }
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      toast('Format logo harus PNG, JPG, atau WebP (SVG tidak diizinkan)', 'error');
      return;
    }

    let optimized;
    try {
      optimized = await optimizeLogoFile(file);
    } catch (error) {
      toast(error.message || 'Gagal memproses gambar logo', 'error');
      return;
    }

    const result = await fetch('/api/upload-logo', {
      method: 'POST',
      headers: { 'Content-Type': optimized.type || 'image/webp' },
      body: optimized,
    }).then((response) => response.json());

    if (result.ok) {
      const sizeKb = Math.max(1, Math.round((optimized.size || result.size || 0) / 1024));
      toast(`Logo diperbarui (${sizeKb} KB)`);
      applyLogo(true);
    } else {
      toast(result.error || 'Gagal mengunggah logo', 'error');
    }
  },

  'reset-logo': async () => {
    await fetch('/api/logo', { method: 'DELETE' });
    resetLogoVisual();
    toast('Logo direset ke default');
  },

  'toggle-bulk-acs-state': (el) => {
    const enabled = el.value === 'true';
    setBulkButtonState({
      enabled,
      buttonSelector: '#btnRunBulkAcs',
      tagSelector: '#acsUrlStatusTag',
    });
  },

  'run-bulk-acs': async () => {
    if ($('#s_acs_enabled')?.value !== 'true') {
      toast('Aktifkan status fitur ubah URL TR-069 terlebih dahulu');
      return;
    }

    const url = ($('#s_acs_url')?.value || '').trim();
    const username = ($('#s_acs_user')?.value || '').trim();
    const password = ($('#s_acs_pass')?.value || '').trim();
    const target = $('#s_acs_target')?.value || 'online';
    const summon = Boolean($('#s_acs_summon')?.checked);

    if (!url.startsWith('http://') && !url.startsWith('https://')) {
      toast('URL TR-069 harus diawali http:// atau https://', 'error');
      return;
    }

    const targetLabel = $('#s_acs_target')?.selectedOptions?.[0]?.textContent || target;
    const confirmed = confirm(
      `PERHATIAN: ubah URL TR-069 / ACS massal.\n\nURL baru: ${url}\nTarget: ${targetLabel}\n\nPastikan URL baru dapat diakses semua ONT target agar perangkat tidak terputus dari ACS.\nLanjutkan?`
    );
    if (!confirmed) return;

    await saveSettings();
    setBulkResult('#bulkAcsResult', 'Mengantrekan perubahan URL TR-069 ke ONT target...');

    const result = await api('/api/devices/bulk-acs-url', {
      method: 'POST',
      body: JSON.stringify({ url, username, password, target, summon }),
    });

    if (result.ok) {
      toast(result.message || 'Perubahan URL TR-069 diantrekan');
      setBulkResult('#bulkAcsResult', result.message || 'Perubahan URL TR-069 diantrekan');
    } else {
      const message = result.error || 'Gagal menjalankan perubahan URL massal';
      toast(message, 'error');
      setBulkResult('#bulkAcsResult', message, 'error');
    }
  },

  'apply-inform-interval-all': async (el) => {
    const target = el.dataset.target || 'online';
    const seconds = normalizeInterval($('#s_inform_int')?.value);
    const targetLabel = target === 'online' ? 'semua ONT online' : 'semua ONT terdaftar';
    if (!confirm(`Terapkan PeriodicInformInterval = ${seconds} detik ke ${targetLabel} sekarang?`)) return;

    await saveSettings();
    setBulkResult('#informBulkRes', 'Mengirim pengaturan interval ke ONT...');

    const result = await api('/api/devices/bulk-inform-interval', {
      method: 'POST',
      body: JSON.stringify({ interval: seconds, target, summon: true }),
    });

    if (result.ok) {
      toast(result.message || 'Interval Inform diantrekan');
      setBulkResult('#informBulkRes', result.message || 'Interval Inform diantrekan');
    } else {
      const message = result.error || 'Gagal mengirim interval';
      toast(message, 'error');
      setBulkResult('#informBulkRes', message, 'error');
    }
  },

  'toggle-bulk-su-state': (el) => {
    const enabled = el.value === 'true';
    setBulkButtonState({
      enabled,
      buttonSelector: '#btnRunBulkSu',
      tagSelector: '#suStatusTag',
    });
  },

  'run-bulk-su': async () => {
    if ($('#s_su_enabled')?.value !== 'true') {
      toast('Aktifkan status fitur massal terlebih dahulu');
      return;
    }

    const username = ($('#s_su_user')?.value || '').trim();
    const password = ($('#s_su_pass')?.value || '').trim();
    const target = $('#s_su_target')?.value || 'online';
    const summon = Boolean($('#s_su_summon')?.checked);

    if (!username && !password) {
      toast('Isi minimal username atau password SuperAdmin baru');
      return;
    }

    const targetLabel = $('#s_su_target')?.selectedOptions?.[0]?.textContent || target;
    const confirmed = confirm(
      `Yakin jalankan ganti SuperUser login ONU secara massal?\n\nTarget: ${targetLabel}\nUsername baru: ${username || '(tidak diubah)'}\nPassword baru: ${password ? '••••••••' : '(tidak diubah)'}\nAuto summon: ${summon ? 'Ya' : 'Tidak'}`
    );
    if (!confirmed) return;

    await saveSettings();
    setBulkResult('#bulkSuResult', 'Mengantrekan task SuperUser ke ONT target...');

    const result = await api('/api/devices/bulk-superuser', {
      method: 'POST',
      body: JSON.stringify({ username, password, target, summon }),
    });

    if (result.ok) {
      toast(result.message || 'Task SuperUser diantrekan');
      setBulkResult(
        '#bulkSuResult',
        `${result.message || 'Task SuperUser diantrekan'} (total perangkat di DB: ${result.total_devices ?? '-'})`
      );
    } else {
      const message = result.error || 'Gagal menjalankan ganti SuperUser massal';
      toast(message, 'error');
      setBulkResult('#bulkSuResult', message, 'error');
    }
  },

  'toggle-bulk-ru-state': (el) => {
    const enabled = el.value === 'true';
    setBulkButtonState({
      enabled,
      buttonSelector: '#btnRunBulkRu',
      tagSelector: '#ruStatusTag',
    });
  },

  'run-bulk-ru': async () => {
    if ($('#s_ru_enabled')?.value !== 'true') {
      toast('Aktifkan status fitur massal terlebih dahulu');
      return;
    }

    const username = ($('#s_ru_user')?.value || '').trim();
    const password = ($('#s_ru_pass')?.value || '').trim();
    const target = $('#s_ru_target')?.value || 'online';
    const summon = Boolean($('#s_ru_summon')?.checked);

    if (!username && !password) {
      toast('Isi minimal username atau password User Biasa baru');
      return;
    }

    const targetLabel = $('#s_ru_target')?.selectedOptions?.[0]?.textContent || target;
    const confirmed = confirm(
      `Yakin jalankan ganti User Biasa login ONU secara massal?\n\nTarget: ${targetLabel}\nUsername baru: ${username || '(tidak diubah)'}\nPassword baru: ${password ? '••••••••' : '(tidak diubah)'}\nAuto summon: ${summon ? 'Ya' : 'Tidak'}`
    );
    if (!confirmed) return;

    await saveSettings();
    setBulkResult('#bulkRuResult', 'Mengantrekan task User Biasa ke ONT target...');

    const result = await api('/api/devices/bulk-user', {
      method: 'POST',
      body: JSON.stringify({ username, password, target, summon }),
    });

    if (result.ok) {
      toast(result.message || 'Task User Biasa diantrekan');
      setBulkResult(
        '#bulkRuResult',
        `${result.message || 'Task User Biasa diantrekan'} (total perangkat di DB: ${result.total_devices ?? '-'})`
      );
    } else {
      const message = result.error || 'Gagal menjalankan ganti User Biasa massal';
      toast(message, 'error');
      setBulkResult('#bulkRuResult', message, 'error');
    }
  },
};
