import { esc, taskStatusClass, taskStatusLabel } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { formatDateTime, t } from '../../../core/i18n.js';

export function renderTasksTab({ device, tasks }) {
  const pendingCount = tasks.filter((task) => task.status === 'pending').length;
  const rows = tasks.map((task) => {
    const cancelable = ['pending', 'running', 'waiting_transfer'].includes(task.status);
    const attempts = task.max_attempts
      ? `${task.attempts ?? 0}/${task.max_attempts}`
      : String(task.attempts ?? 0);
    const detail = [
      task.result || '',
      task.last_error ? t('Error terakhir: {error}', { error: task.last_error }) : '',
      task.next_retry_at ? t('Retry berikutnya: {time}', { time: formatDateTime(task.next_retry_at) }) : '',
    ].filter(Boolean).join(' · ');
    return `
      <tr>
        <td class="mono">${esc(formatDateTime(task.created_at))}</td>
        <td>
          <strong>${esc(task.task_type)}</strong>
          <div class="device-status-note mono">${esc(attempts)} attempt</div>
        </td>
        <td>
          <span class="tag ${taskStatusClass(task.status)}">${esc(taskStatusLabel(task.status))}</span>
          <div class="device-status-note mono">${esc(task.status)}</div>
        </td>
        <td class="wrap">${esc(detail || '-')}</td>
        <td>
          ${cancelable ? `
            <button
              type="button"
              class="btn btn-ghost btn-sm btn-danger-ghost"
              data-action="cancel-task"
              data-id="${esc(task.id)}"
              title="${t('Batalkan task')}">
              ${icon('trash', 'icon-sm')} ${t('Batalkan')}
            </button>` : '-'}
        </td>
      </tr>`;
  }).join('');

  return `
    <div class="row-between mb-10">
      <span class="muted">${t('{count} task ditampilkan', { count: tasks.length })}</span>
      ${pendingCount > 0 ? `
        <button
          type="button"
          class="btn btn-ghost btn-sm btn-danger-ghost"
          data-action="clear-device-tasks"
          data-id="${esc(device.id)}">
          ${icon('trash', 'icon-sm')} ${t('Bersihkan pending ({count})', { count: pendingCount })}
        </button>` : ''}
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>${t('Waktu')}</th>
            <th>${t('Task')}</th>
            <th>${t('Status')}</th>
            <th>${t('Hasil')}</th>
            <th>${t('Aksi')}</th>
          </tr>
        </thead>
        <tbody>
          ${tasks.length === 0
            ? `<tr><td colspan="5" class="empty-state">${t('Belum ada task untuk perangkat ini.')}</td></tr>`
            : rows}
        </tbody>
      </table>
    </div>`;
}
