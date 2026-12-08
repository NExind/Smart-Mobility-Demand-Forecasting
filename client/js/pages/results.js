document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatDate, recBadge, renderHeader, showAlert, isWithinTrainedArea, map } = window.SM;
  renderHeader('/predict');

  const id = new URLSearchParams(window.location.search).get('id');
  const alertBox = document.getElementById('results-alert');
  const subtitle = document.getElementById('results-subtitle');

  if (!id) {
    subtitle.textContent = 'No prediction ID selected.';
    return showAlert(alertBox, 'Open a prediction from History or generate a new forecast first.', 'info');
  }

  document.getElementById('results-actions').insertAdjacentHTML(
    'afterbegin',
    `<a href="/prediction-details?id=${encodeURIComponent(id)}" class="btn btn-secondary">Edit Title / Notes &amp; View Input</a>`
  );

  try {
    const { data } = await api(`/api/predictions/${encodeURIComponent(id)}`);
    const record = data.prediction;
    const ml = record.response;

    const hourStr = `${String(ml.input.hour).padStart(2, '0')}:00`;
    subtitle.textContent = `${record.title ? `${record.title} — ` : ''}${ml.input.day_name}, ${ml.input.date} at ${hourStr}`;

    if (ml.warnings?.length) {
      showAlert(document.getElementById('warnings-box'), 'Model Advisory Warnings:', 'warning', ml.warnings);
    }

    document.getElementById('res-trips').textContent = ml.prediction.predicted_hourly_bicycle_trips;
    document.getElementById('res-context').textContent = `${ml.input.day_name} (${ml.input.is_weekend ? 'Weekend' : 'Weekday'})`;
    document.getElementById('res-capacity').textContent = `${ml.capacity.recommended_concurrent_capacity} bikes`;
    document.getElementById('res-concurrent').textContent =
      `Concurrent: ${ml.capacity.estimated_concurrent_bicycles} (+${ml.capacity.safety_buffer_pct}% buffer, ${ml.capacity.mean_trip_duration_minutes}m avg trip)`;

    const diff = ml.baseline.difference_from_baseline_pct;
    document.getElementById('res-diff').textContent = `${diff > 0 ? '+' : ''}${diff}%`;
    document.getElementById('res-baseline').textContent = `Weekday-hour baseline: ${ml.baseline.weekday_hour_baseline_demand} trips`;
    document.getElementById('res-profile').textContent = ml.prediction.demand_profile;
    document.getElementById('res-profile-avg').textContent = `Profile mean: ${ml.prediction.profile_average_demand} trips/hr`;

    document.getElementById('res-rec-badge').innerHTML = recBadge(ml.capacity.recommendation);
    document.getElementById('res-profile-desc').textContent = ml.prediction.profile_description || '';

    const hasCoords = record.input.latitude !== null && record.input.longitude !== null;
    document.getElementById('res-location-value').textContent = hasCoords
      ? `Latitude ${Number(record.input.latitude).toFixed(6)}, Longitude ${Number(record.input.longitude).toFixed(6)} — stored for location context only (city-wide ML model uses weather and calendar inputs).`
      : 'No custom coordinates provided (city-wide Bergen prediction).';

    document.getElementById('res-station-method').textContent = ml.station_allocation.method || '';
    const stationsHtml = (ml.station_allocation.top_stations || []).map((st) => {
      const width = Math.min(100, Math.max(2, Number(st.historical_share_pct) * 4));
      return `
        <tr>
          <td>${escapeHtml(st.station_name)} (#${escapeHtml(st.station_id)})</td>
          <td>${escapeHtml(st.historical_share_pct)}%</td>
          <td>${escapeHtml(st.expected_pickups)}</td>
          <td><div class="bar-track"><div class="bar-fill" style="width:${width}%"></div></div></td>
        </tr>`;
    }).join('');

    const rem = ml.station_allocation.remaining_stations;
    const remRow = rem
      ? `<tr><td>Remaining Network Stations</td><td>${escapeHtml(rem.share_pct)}%</td><td>${escapeHtml(rem.expected_pickups)}</td><td>Rest of network</td></tr>`
      : '';

    document.getElementById('stations-table-wrap').innerHTML = `
      <table>
        <thead><tr><th>Station</th><th>Historical Share</th><th>Expected Pickups</th><th>Distribution</th></tr></thead>
        <tbody>${stationsHtml}${remRow}</tbody>
      </table>`;

    if (ml.training_period) {
      document.getElementById('res-training-period').textContent =
        `Trained on ${ml.training_period.start} to ${ml.training_period.end}. Record saved at ${formatDate(record.createdAt)}.`;
    }

    document.getElementById('results-body').classList.remove('hidden');

    // Render Bergen forecast heatmap
    const legendEl = document.getElementById('results-heatmap-legend');
    try {
      const { data: dataset } = await api('/api/predictions/heatmap');
      const controller = map.createHeatmapController(document.getElementById('results-heatmap'), dataset);
      if (controller) {
        const pts = controller.update({
          dow: ml.input.day_of_week,
          hour: ml.input.hour,
          predictedTrips: ml.prediction.predicted_hourly_bicycle_trips
        });

        if (hasCoords && dataset.bounds) {
          const lat = Number(record.input.latitude);
          const lng = Number(record.input.longitude);
          const padBounds = {
            minLat: dataset.bounds.paddedBounds[0][0],
            maxLat: dataset.bounds.paddedBounds[1][0],
            minLng: dataset.bounds.paddedBounds[0][1],
            maxLng: dataset.bounds.paddedBounds[1][1]
          };
          if (isWithinTrainedArea(lat, lng, padBounds)) {
            window.L.marker([lat, lng]).addTo(controller.map).bindPopup('Selected Prediction Pin');
          }
        }

        const sorted = [...pts].sort((a, b) => (b.expectedPickups ?? 0) - (a.expectedPickups ?? 0));
        const top = sorted[0];
        const low = sorted[sorted.length - 1];
        map.renderLegend(
          legendEl,
          top && low
            ? `${ml.input.day_name} ${hourStr} forecast across ${dataset.stationCount} Bergen stations — highest: ${top.name} (~${top.expectedPickups} trips/hr), lowest: ${low.name} (~${low.expectedPickups} trips/hr).`
            : ''
        );
      }
    } catch {
      legendEl.innerHTML = '<p class="form-hint">Bergen forecast heatmap could not be loaded.</p>';
    }
  } catch (err) {
    subtitle.textContent = 'Could not load prediction.';
    showAlert(alertBox, err.message, 'error');
  }
});
