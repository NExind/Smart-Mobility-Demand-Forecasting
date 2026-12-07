(function initHistoryPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/history');

    const subtitle = document.getElementById('history-subtitle');
    subtitle.textContent = 'System-wide prediction records sorted newest first.';

    const alertBox = document.getElementById('history-alert');
    const filterForm = document.getElementById('filter-form');
    const resetBtn = document.getElementById('filter-reset');
    const tableWrap = document.getElementById('history-table-wrap');
    const paginationBar = document.getElementById('pagination-bar');
    const paginationInfo = document.getElementById('pagination-info');
    const prevBtn = document.getElementById('prev-page');
    const nextBtn = document.getElementById('next-page');

    let currentPage = 1;
    const limit = 10;

    async function loadHistory(page = 1) {
      currentPage = page;
      ui.hideAlert(alertBox);

      const params = {
        page: currentPage,
        limit,
        search: filterForm.search.value.trim(),
        date: filterForm.date.value,
        demandProfile: filterForm.demandProfile.value,
        recommendation: filterForm.recommendation.value
      };

      try {
        const res = await api.listPredictions(params);
        const records = res.data || [];
        const pag = res.pagination;

        if (records.length === 0 && pag.total > 0 && currentPage > pag.totalPages) {
          return loadHistory(pag.totalPages);
        }

        ui.clearEl(tableWrap);
        if (records.length === 0) {
          paginationBar.classList.add('hidden');
          tableWrap.appendChild(
            ui.el('div', { className: 'empty-state' }, [
              ui.el('p', { text: 'No matching prediction records found.' }),
              ui.el('a', { href: '/predict', className: 'btn btn-primary btn-sm', text: 'Create Prediction' })
            ])
          );
          return;
        }

        const table = ui.el('table');
        const headCells = [
          ui.el('th', { text: 'Title' }),
          ui.el('th', { text: 'Forecast Target' }),
          ui.el('th', { text: 'Location' }),
          ui.el('th', { text: 'Trips / hr' }),
          ui.el('th', { text: 'Profile' }),
          ui.el('th', { text: 'Recommendation' }),
          ui.el('th', { text: 'Created' }),
          ui.el('th', { text: 'Attributed User' }),
          ui.el('th', { text: 'Actions' })
        ];
        table.appendChild(ui.el('thead', {}, [ui.el('tr', {}, headCells)]));

        const tbody = ui.el('tbody');
        records.forEach((rec) => {
          const pred = rec.response?.prediction || {};
          const cap = rec.response?.capacity || {};
          const hasCoords =
            rec.input?.latitude !== null &&
            rec.input?.latitude !== undefined &&
            rec.input?.longitude !== null &&
            rec.input?.longitude !== undefined;
          const locText = hasCoords
            ? `${Number(rec.input.latitude).toFixed(4)}, ${Number(rec.input.longitude).toFixed(4)}`
            : 'City-wide';

          const deleteBtn = ui.el('button', {
            type: 'button',
            className: 'btn btn-danger btn-sm',
            text: 'Delete'
          });
          deleteBtn.addEventListener('click', async () => {
            if (!window.confirm('Delete this prediction record? This cannot be undone.')) {
              return;
            }
            try {
              await api.deletePrediction(rec.id);
              await loadHistory(currentPage);
            } catch (err) {
              ui.showAlert(alertBox, err.message, 'error');
            }
          });

          const rowCells = [
            ui.el('td', { text: rec.title || '(Untitled)' }),
            ui.el('td', { text: `${rec.input.date} ${String(rec.input.hour).padStart(2, '0')}:00` }),
            ui.el('td', { text: locText }),
            ui.el('td', { text: String(pred.predicted_hourly_bicycle_trips ?? '-') }),
            ui.el('td', { text: pred.demand_profile || '-' }),
            ui.el('td', {}, [
              ui.el('span', {
                className: ui.getRecommendationBadgeClass(cap.recommendation),
                text: cap.recommendation || '-'
              })
            ]),
            ui.el('td', { text: ui.formatDateTime(rec.createdAt) }),
            ui.el('td', {
              text: rec.createdBy ? `${rec.createdBy.name} (${rec.createdBy.email})` : String(rec.userId)
            }),
            ui.el('td', {}, [
              ui.el('div', { className: 'btn-row' }, [
                ui.el('a', {
                  href: `/prediction-details?id=${encodeURIComponent(rec.id)}`,
                  className: 'btn btn-secondary btn-sm',
                  text: 'Details'
                }),
                ui.el('a', {
                  href: `/results?id=${encodeURIComponent(rec.id)}`,
                  className: 'btn btn-secondary btn-sm',
                  text: 'Results'
                }),
                deleteBtn
              ])
            ])
          ];

          tbody.appendChild(ui.el('tr', {}, rowCells));
        });

        table.appendChild(tbody);
        tableWrap.appendChild(table);

        paginationBar.classList.remove('hidden');
        paginationInfo.textContent = `Page ${pag.page} of ${pag.totalPages} (${pag.total} total record${pag.total === 1 ? '' : 's'})`;
        prevBtn.disabled = !pag.hasPrevPage;
        nextBtn.disabled = !pag.hasNextPage;
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error');
      }
    }

    filterForm.addEventListener('submit', (event) => {
      event.preventDefault();
      loadHistory(1);
    });

    resetBtn.addEventListener('click', () => {
      filterForm.reset();
      loadHistory(1);
    });

    prevBtn.addEventListener('click', () => {
      if (currentPage > 1) loadHistory(currentPage - 1);
    });

    nextBtn.addEventListener('click', () => {
      loadHistory(currentPage + 1);
    });

    await loadHistory(1);
  });
})();
