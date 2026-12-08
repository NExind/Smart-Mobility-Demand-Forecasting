document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatDate, recBadge, renderHeader, showAlert, hideAlert } = window.SM;
  renderHeader('/history');

  const alertBox = document.getElementById('history-alert');
  const filterForm = document.getElementById('filter-form');
  const tableWrap = document.getElementById('history-table-wrap');
  const pagBar = document.getElementById('pagination-bar');
  const pagInfo = document.getElementById('pagination-info');
  const prevBtn = document.getElementById('prev-page');
  const nextBtn = document.getElementById('next-page');

  let currentPage = 1;

  async function loadHistory(page = 1) {
    currentPage = page;
    hideAlert(alertBox);

    const params = new URLSearchParams({ page: String(currentPage), limit: '10' });
    if (filterForm.search.value.trim()) params.set('search', filterForm.search.value.trim());
    if (filterForm.date.value) params.set('date', filterForm.date.value);
    if (filterForm.demandProfile.value) params.set('demandProfile', filterForm.demandProfile.value);
    if (filterForm.recommendation.value) params.set('recommendation', filterForm.recommendation.value);

    try {
      const { data: records, pagination: pag } = await api(`/api/predictions?${params}`);
      if (!records.length && pag.total > 0 && currentPage > pag.totalPages) {
        return loadHistory(pag.totalPages);
      }

      if (!records.length) {
        pagBar.classList.add('hidden');
        tableWrap.innerHTML = `
          <div class="empty-state">
            <p>No matching prediction records found.</p>
            <a href="/predict" class="btn btn-primary btn-sm">Create Prediction</a>
          </div>`;
        return;
      }

      const rowsHtml = records.map((r) => {
        const pred = r.response.prediction;
        const cap = r.response.capacity;
        const loc = r.input.latitude !== null && r.input.longitude !== null
          ? `${Number(r.input.latitude).toFixed(4)}, ${Number(r.input.longitude).toFixed(4)}`
          : 'City-wide';
        const owner = r.createdBy ? `${r.createdBy.name} (${r.createdBy.email})` : r.userId;

        return `
          <tr>
            <td>${escapeHtml(r.title || '(Untitled)')}</td>
            <td>${escapeHtml(r.input.date)} ${String(r.input.hour).padStart(2, '0')}:00</td>
            <td>${escapeHtml(loc)}</td>
            <td>${escapeHtml(pred.predicted_hourly_bicycle_trips)}</td>
            <td>${escapeHtml(pred.demand_profile)}</td>
            <td>${recBadge(cap.recommendation)}</td>
            <td>${escapeHtml(formatDate(r.createdAt))}</td>
            <td>${escapeHtml(owner)}</td>
            <td>
              <div class="btn-row">
                <a href="/prediction-details?id=${encodeURIComponent(r.id)}" class="btn btn-secondary btn-sm">Details</a>
                <a href="/results?id=${encodeURIComponent(r.id)}" class="btn btn-secondary btn-sm">Results</a>
                <button type="button" class="btn btn-danger btn-sm delete-btn" data-id="${escapeHtml(r.id)}">Delete</button>
              </div>
            </td>
          </tr>`;
      }).join('');

      tableWrap.innerHTML = `
        <table>
          <thead>
            <tr>
              <th>Title</th><th>Forecast Target</th><th>Location</th><th>Trips / hr</th>
              <th>Profile</th><th>Recommendation</th><th>Created</th><th>Attributed User</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;

      pagBar.classList.remove('hidden');
      pagInfo.textContent = `Page ${pag.page} of ${pag.totalPages} (${pag.total} total record${pag.total === 1 ? '' : 's'})`;
      prevBtn.disabled = !pag.hasPrevPage;
      nextBtn.disabled = !pag.hasNextPage;
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  }

  tableWrap.addEventListener('click', async (e) => {
    const btn = e.target.closest('.delete-btn');
    if (!btn) return;
    if (!window.confirm('Delete this prediction record? This cannot be undone.')) return;
    try {
      await api(`/api/predictions/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
      await loadHistory(currentPage);
    } catch (err) {
      showAlert(alertBox, err.message, 'error');
    }
  });

  filterForm.addEventListener('submit', (e) => {
    e.preventDefault();
    loadHistory(1);
  });
  document.getElementById('filter-reset').addEventListener('click', () => {
    filterForm.reset();
    loadHistory(1);
  });
  prevBtn.addEventListener('click', () => { if (currentPage > 1) loadHistory(currentPage - 1); });
  nextBtn.addEventListener('click', () => loadHistory(currentPage + 1));

  await loadHistory(1);
});
