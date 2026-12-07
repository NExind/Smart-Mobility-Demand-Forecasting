(function initPredictionDetailsPage() {
  const { api, ui } = window.SM;

  function resolveRecordId() {
    const params = new URLSearchParams(window.location.search);
    const queryId = params.get('id');
    if (queryId) return queryId;

    const match = window.location.pathname.match(/^\/predictions\/([1-9]\d*)$/);
    return match ? match[1] : null;
  }

  function renderKeyValueList(container, entries) {
    ui.clearEl(container);
    entries.forEach(([label, val]) => {
      container.appendChild(
        ui.el('div', { className: 'kv-item' }, [
          ui.el('dt', { text: label }),
          ui.el('dd', { text: String(val) })
        ])
      );
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/history');

    const recordId = resolveRecordId();
    const alertBox = document.getElementById('details-alert');
    const subtitle = document.getElementById('details-subtitle');
    const resultsLink = document.getElementById('view-results-link');
    const deleteBtn = document.getElementById('delete-record-btn');

    if (!recordId) {
      subtitle.textContent = 'Missing prediction ID.';
      ui.showAlert(alertBox, 'Select a record from Prediction History to view details.', 'error');
      return;
    }

    try {
      const res = await api.getPrediction(recordId);
      const record = res.data.prediction;
      const ml = record.response;

      subtitle.textContent = `Record ${record.id} — Saved ${ui.formatDateTime(record.createdAt)}`;
      resultsLink.href = `/results?id=${encodeURIComponent(record.id)}`;
      resultsLink.classList.remove('hidden');
      deleteBtn.classList.remove('hidden');

      document.getElementById('meta-title').value = record.title || '';
      document.getElementById('meta-notes').value = record.notes || '';

      renderKeyValueList(document.getElementById('output-kv'), [
        ['Predicted Hourly Trips', ml.prediction.predicted_hourly_bicycle_trips],
        ['Demand Profile', ml.prediction.demand_profile],
        ['Weekday-Hour Baseline', ml.baseline.weekday_hour_baseline_demand],
        ['Difference vs Baseline', `${ml.baseline.difference_from_baseline_pct}%`],
        ['Recommendation', ml.capacity.recommendation],
        ['Concurrent Bicycles', ml.capacity.estimated_concurrent_bicycles],
        ['Recommended Capacity', ml.capacity.recommended_concurrent_capacity],
        ['Updated At', ui.formatDateTime(record.updatedAt)]
      ]);

      const inp = record.input;
      renderKeyValueList(document.getElementById('input-kv'), [
        ['Date', inp.date],
        ['Hour', `${String(inp.hour).padStart(2, '0')}:00`],
        ['Temperature (°C)', inp.temperature],
        ['Min Temp (°C)', inp.min_temperature],
        ['Max Temp (°C)', inp.max_temperature],
        ['Humidity (%)', inp.humidity],
        ['Wind Speed (m/s)', inp.wind_speed],
        ['Precipitation (mm)', inp.precipitation],
        ['Sunshine (min)', inp.sunshine],
        ['Weather Code', inp.weather],
        ['Season Code', inp.season],
        ['Holiday', inp.is_holiday ? 'Yes' : 'No'],
        [
          'Selected Latitude',
          inp.latitude !== null && inp.latitude !== undefined ? Number(inp.latitude).toFixed(6) : 'Not set'
        ],
        [
          'Selected Longitude',
          inp.longitude !== null && inp.longitude !== undefined ? Number(inp.longitude).toFixed(6) : 'Not set'
        ],
        [
          'Location Used in ML Model',
          inp.location_influences_model ? 'Yes' : 'No (City-wide Bergen model)'
        ]
      ]);

      const stationsWrap = document.getElementById('details-stations-wrap');
      ui.clearEl(stationsWrap);
      const table = ui.el('table');
      table.appendChild(
        ui.el('thead', {}, [
          ui.el('tr', {}, [
            ui.el('th', { text: 'Station' }),
            ui.el('th', { text: 'Share %' }),
            ui.el('th', { text: 'Expected Pickups' })
          ])
        ])
      );
      const tbody = ui.el('tbody');
      (ml.station_allocation.top_stations || []).forEach((s) => {
        tbody.appendChild(
          ui.el('tr', {}, [
            ui.el('td', { text: `${s.station_name} (#${s.station_id})` }),
            ui.el('td', { text: `${s.historical_share_pct}%` }),
            ui.el('td', { text: String(s.expected_pickups) })
          ])
        );
      });
      table.appendChild(tbody);
      stationsWrap.appendChild(table);

      document.getElementById('details-body').classList.remove('hidden');

      const patchForm = document.getElementById('patch-form');
      const saveBtn = document.getElementById('save-meta-btn');
      patchForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        ui.hideAlert(alertBox);
        saveBtn.disabled = true;
        saveBtn.textContent = 'Saving...';
        try {
          const updated = await api.updatePrediction(recordId, {
            title: document.getElementById('meta-title').value.trim(),
            notes: document.getElementById('meta-notes').value.trim()
          });
          ui.showAlert(alertBox, 'Title and notes updated successfully.', 'success');
          subtitle.textContent = `Record ${updated.data.prediction.id} — Last updated ${ui.formatDateTime(updated.data.prediction.updatedAt)}`;
        } catch (err) {
          ui.showAlert(alertBox, err.message, 'error', err.details);
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save Changes';
        }
      });

      deleteBtn.addEventListener('click', async () => {
        if (!window.confirm('Permanently delete this prediction record?')) return;
        try {
          await api.deletePrediction(recordId);
          window.location.href = '/history';
        } catch (err) {
          ui.showAlert(alertBox, err.message, 'error');
        }
      });
    } catch (err) {
      subtitle.textContent = 'Unable to load record.';
      ui.showAlert(alertBox, err.message, 'error');
    }
  });
})();
