import { esc } from '../../../core/utils.js';
import { formatDateTime, t } from '../../../core/i18n.js';

function outcomeClass(outcome) {
  const value = String(outcome || '').toLowerCase();
  if (value.includes('fault') || value.includes('malformed') || value.includes('unknown') || value.includes('error')) {
    return 'tag-off';
  }
  return 'tag-on';
}

export function renderCwmpTab({ cwmpRequests = [], informEventHistory = [] }) {
  const rows = cwmpRequests.map((item) => `
    <tr>
      <td class="mono">${esc(formatDateTime(item.created_at))}</td>
      <td><strong class="mono">${esc(item.method || '-')}</strong></td>
      <td><span class="tag ${outcomeClass(item.outcome)}">${esc(item.outcome || 'ok')}</span></td>
      <td class="mono">${esc(item.duration_ms ?? 0)} ms</td>
    </tr>`).join('');

  const eventRows = informEventHistory
    .slice()
    .reverse()
    .map((entry) => {
      const events = Array.isArray(entry.events) ? entry.events : [];
      return `
        <tr>
          <td class="mono">${esc(formatDateTime(entry.time))}</td>
          <td>${events.length
            ? `<div class="tag-row">${events.map((event) => `<span class="tag tag-info">${esc(event)}</span>`).join('')}</div>`
            : '-'}</td>
        </tr>`;
    }).join('');

  return `
    <div class="cwmp-audit-grid">
      <section>
        <h4>${t('Riwayat request CWMP terakhir')}</h4>
        <div class="table-wrap tall">
          <table>
            <thead>
              <tr>
                <th>${t('Waktu')}</th>
                <th>${t('Method')}</th>
                <th>${t('Outcome')}</th>
                <th>${t('Durasi')}</th>
              </tr>
            </thead>
            <tbody>
              ${rows || `<tr><td colspan="4" class="empty-state">${t('Belum ada request CWMP tercatat untuk perangkat ini.')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
      <section>
        <h4>${t('Riwayat event Inform')}</h4>
        <div class="table-wrap tall">
          <table>
            <thead>
              <tr>
                <th>${t('Waktu')}</th>
                <th>${t('Events')}</th>
              </tr>
            </thead>
            <tbody>
              ${eventRows || `<tr><td colspan="2" class="empty-state">${t('Belum ada event Inform tercatat.')}</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
}
