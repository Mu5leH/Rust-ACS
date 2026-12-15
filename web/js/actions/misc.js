import { $, api, toast } from '../core/api.js';
import { state } from '../core/state.js';
import { refresh } from '../core/actions.js';

export const faultsActions = {
  'clear-faults': async () => {
    if (!confirm('Hapus semua riwayat fault?')) return;

    const result = await api('/api/faults', { method: 'DELETE' });
    if (result.ok) {
      state.faultPage = 1;
      toast(`${result.deleted} fault dibersihkan`);
      await refresh();
    } else {
      toast(result.error || 'Gagal membersihkan fault', 'error');
    }
  },

  'set-fault-page': async (el) => {
    const page = parseInt(el.dataset.page || '1', 10);
    if (!Number.isFinite(page) || page < 1 || page === state.faultPage) return;
    state.faultPage = page;
    await refresh();
  },

  'set-fault-limit': async (el) => {
    const limit = parseInt(el.value || '25', 10);
    if (![25, 50, 100].includes(limit)) return;
    state.faultLimit = limit;
    state.faultPage = 1;
    await refresh();
  },
};

export const importActions = {
  'do-import': async () => {
    const url = $('#imp_url')?.value || '';
    toast('Mengimpor perangkat ONT, preset, provision, dan virtual parameter...');

    const result = await api('/api/import/genieacs', {
      method: 'POST',
      body: JSON.stringify({ nbi_url: url }),
    });

    if (result.ok) {
      toast(`Berhasil impor ${result.imported} ONT beserta preset/provision/vparam`);
      state.page = 'dashboard';
      state.deviceId = null;
      await refresh();
    } else {
      toast(result.error || 'Impor gagal', 'error');
    }
  },
};
