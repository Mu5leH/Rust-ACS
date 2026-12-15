import { esc } from '../../../core/utils.js';

export function renderTasksTab({ tasks }) {
  return `
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Waktu</th>
            <th>Task</th>
            <th>Status</th>
            <th>Hasil</th>
          </tr>
        </thead>
        <tbody>
          ${tasks.length === 0
            ? '<tr><td colspan="4" class="empty-state">Belum ada task untuk perangkat ini.</td></tr>'
            : tasks.map((task) => `
                <tr>
                  <td class="mono">${esc(task.created_at)}</td>
                  <td><strong>${esc(task.task_type)}</strong></td>
                  <td><span class="tag tag-info">${esc(task.status)}</span></td>
                  <td>${esc(task.result || '-')}</td>
                </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}
