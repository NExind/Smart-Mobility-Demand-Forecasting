document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatDate, renderHeader, showAlert, hideAlert } = window.SM;
  renderHeader('/history');

  const queryId = new URLSearchParams(window.location.search).get('id');
  const pathMatch = window.location.pathname.match(/^\/predictions\/([1-9]\d*)$/);
  const recordId = queryId || (pathMatch ? pathMatch[1] : null);

  const alertBox = document.getElementById('details-alert');
  const subtitle = document.getElementById('details-subtitle');
  const resultsLink = document.getElementById('view-results-link');
  const deleteBtn = document.getElementById('delete-record-btn');

  if (!recordId) {
    subtitle.textContent = 'Missing prediction ID.';
    return showAlert(alertBox, 'Select a record from Prediction History to view details.', 'error');
  }

  const renderKv = (elId, items) => {
    document.getElementById(elId).innerHTML = items
      .map(([k, v]) => `<div class="kv-item"><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`)
      .join('');
  };

  try {
    const { data } = await api(`/api/predictions/${encodeURIComponent(recordId)}`);
    const record = data.prediction;
    const ml = record.response;
    const inp = record.input;

    subtitle.textContent = `Record ${record.id} — Saved ${formatDate(record.createdAt)}`;
    resultsLink.href = `/results?id=${encodeURIComponent(record.id)}`;
    resultsLink.classList.remove('hidden');
    deleteBtn.classList.remove('hidden');

    document.getElementById('meta-title').value = record.title || '';
    document.getElementById('meta-notes').value = record.notes || '';

    renderKv('output-kv', [
      ['Predicted Hourly Trips', ml.prediction.predicted_hourly_bicycle_trips],
      ['Demand Profile', ml.prediction.demand_profile],
      ['Weekday-Hour Baseline', ml.baseline.weekday_hour_baseline_demand],
      ['Difference vs Baseline', `${ml.baseline.difference_from_baseline_pct}%`],
      ['Recommendation', ml.capacity.recommendation],
      ['Concurrent Bicycles', ml.capacity.estimated_concurrent_bicycles],
      ['Recommended Capacity', ml.capacity.recommended_concurrent_capacity],
      ['Updated At', formatDate(record.updatedAt)]
    ]);

    renderKv('input-kv', [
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
      ['Selected Latitude', inp.latitude !== null ? Number(inp.latitude).toFixed(6) : 'Not set'],
      ['Selected Longitude', inp.longitude !== null ? Number(inp.longitude).toFixed(6) : 'Not set'],
      ['Location Used in ML Model', inp.location_influences_model ? 'Yes' : 'No (City-wide Bergen model)']
    ]);

    const rowsHtml = (ml.station_allocation.top_stations || [])
      .map((s) => `
        <tr>
          <td>${escapeHtml(s.station_name)} (#${escapeHtml(s.station_id)})</td>
          <td>${escapeHtml(s.historical_share_pct)}%</td>
          <td>${escapeHtml(s.expected_pickups)}</td>
        </tr>`)
      .join('');
    document.getElementById('details-stations-wrap').innerHTML = `
      <table>
        <thead><tr><th>Station</th><th>Share %</th><th>Expected Pickups</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;

    document.getElementById('details-body').classList.remove('hidden');

    const saveBtn = document.getElementById('save-meta-btn');
    document.getElementById('patch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      hideAlert(alertBox);
      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving...';
      try {
        const res = await api(`/api/predictions/${encodeURIComponent(recordId)}`, {
          method: 'PATCH',
          body: {
            title: document.getElementById('meta-title').value.trim(),
            notes: document.getElementById('meta-notes').value.trim()
          }
        });
        showAlert(alertBox, 'Title and notes updated successfully.', 'success');
        subtitle.textContent = `Record ${res.data.prediction.id} — Last updated ${formatDate(res.data.prediction.updatedAt)}`;
      } catch (err) {
        showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save Changes';
      }
    });

    deleteBtn.addEventListener('click', async () => {
      if (!window.confirm('Permanently delete this prediction record?')) return;
      try {
        await api(`/api/predictions/${encodeURIComponent(recordId)}`, { method: 'DELETE' });
        window.location.href = '/history';
      } catch (err) {
        showAlert(alertBox, err.message, 'error');
      }
    });
  } catch (err) {
    subtitle.textContent = 'Unable to load record.';
    showAlert(alertBox, err.message, 'error');
  }
});
