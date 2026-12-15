import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { renderPagination } from '../core/pagination.js';
import { state } from '../core/state.js';
import { esc } from '../core/utils.js';

export async function renderFaults(view) {
  const pageData = await api(`/api/faults?page=${state.faultPage}&limit=${state.faultLimit}`);
  const list = pageData.items || [];
  const total = pageData.total || 0;
  state.faultPage = pageData.page || 1;

  const rows = list.map((fault) => `
    <tr>
      <td class="mono">${esc(fault.created_at)}</td>
      <td class="mono">${esc(fault.device_id)}</td>
      <td><span class="tag tag-off">${esc(fault.code)}</span></td>
      <td class="wrap">${esc(fault.message)}</td>
    </tr>`).join('');

  const pagination = renderPagination({
    page: state.faultPage,
    totalPages: pageData.total_pages || 0,
    total,
    limit: state.faultLimit,
    action: 'set-fault-page',
    limitChange: 'set-fault-limit',
  });

  view.innerHTML = `
    <div class="page faults-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Riwayat fault</h1>
          <p>Catatan kegagalan CWMP yang diterima dari perangkat terdaftar.</p>
        </div>
        <div class="page-header-actions">
          <span class="page-count">${total} catatan</span>
          ${total > 0
            ? `<button type="button" class="btn btn-danger btn-sm" data-action="clear-faults">
                ${icon('trash', 'icon-sm')} Bersihkan riwayat
              </button>`
            : ''}
        </div>
      </header>

      <section class="panel panel-flush">
        ${total === 0
          ? '<p class="empty-state good">Tidak ada fault tercatat.</p>'
          : `<div class="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Waktu</th>
                    <th>Device</th>
                    <th>Code</th>
                    <th>Message</th>
                  </tr>
                </thead>
                <tbody>${rows}</tbody>
              </table>
            </div>
            ${pagination}`}
      </section>
    </div>`;
}
