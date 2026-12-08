document.addEventListener('DOMContentLoaded', async () => {
  const { api, escapeHtml, formatDate, recBadge, renderHeader, showAlert, map } = window.SM;
  renderHeader('/dashboard');

  const alertBox = document.getElementById('dashboard-alert');
  const healthBox = document.getElementById('health-status');

  // Load health status
  try {
    const { data: h } = await api('/api/health');
    const dbOk = h.database.connected;
    const mlOk = h.mlService.reachable && h.mlService.modelLoaded;
    healthBox.innerHTML = `
      <span class="badge ${dbOk ? 'badge-success' : 'badge-danger'}">
        MySQL: ${escapeHtml(h.database.state)}${h.database.database ? ` (${escapeHtml(h.database.database)})` : ''}
      </span>
      <span class="badge ${mlOk ? 'badge-success' : 'badge-warning'}">
        Python ML Service: ${h.mlService.reachable ? (h.mlService.modelLoaded ? 'ready' : 'model not loaded') : 'unreachable'}
      </span>`;
  } catch {
    healthBox.innerHTML = '<span class="badge badge-danger">Health check unavailable</span>';
  }

  // Load Bergen station heatmap
  const dowSelect = document.getElementById('dash-heatmap-dow');
  const hourSelect = document.getElementById('dash-heatmap-hour');
  const legendEl = document.getElementById('dashboard-heatmap-legend');
  try {
    const { data: dataset } = await api('/api/predictions/heatmap');
    const controller = map.createHeatmapController(document.getElementById('dashboard-heatmap'), dataset);

    function refreshHeatmap() {
      if (!controller) return;
      const isAll = dowSelect.value === 'all';
      hourSelect.disabled = isAll;
      const pts = controller.update(isAll ? {} : { dow: Number(dowSelect.value), hour: Number(hourSelect.value) });
      const sorted = [...pts].sort((a, b) => b.sharePct - a.sharePct);
      const top = sorted[0];
      const low = sorted[sorted.length - 1];
      const summary = top && low
        ? `Trained area: ${dataset.region} (${dataset.stationCount} stations). Peak hotspot: ${top.name} (${top.sharePct}% share); lowest: ${low.name} (${low.sharePct}% share).`
        : '';
      map.renderLegend(legendEl, summary);
    }

    dowSelect.addEventListener('change', refreshHeatmap);
    hourSelect.addEventListener('change', refreshHeatmap);
    refreshHeatmap();
  } catch {
    legendEl.innerHTML = '<p class="form-hint">Bergen heatmap data could not be loaded.</p>';
  }

  // Load KPIs and recent predictions
  try {
    const { data } = await api('/api/predictions/dashboard-summary');
    const { summary, usersSummary, recentPredictions } = data;

    document.getElementById('kpi-total').textContent = summary.totalPredictions;
    document.getElementById('kpi-avg').textContent = summary.averagePredictedDemand;
    document.getElementById('kpi-peak').textContent = summary.peakPredictedDemand;
    document.getElementById('kpi-increase').textContent = summary.increaseRecommendations;
    document.getElementById('kpi-users').textContent = usersSummary.totalUsers;
    document.getElementById('kpi-users-meta').textContent =
      `${usersSummary.activeUsers} active, ${usersSummary.inactiveUsers} deactivated`;

    const recentBox = document.getElementById('recent-container');
    if (!recentPredictions.length) {
      recentBox.innerHTML = `
        <div class="empty-state">
          <p>No prediction records saved yet.</p>
          <a href="/predict" class="btn btn-primary btn-sm">Generate First Prediction</a>
        </div>`;
      return;
    }

    const rowsHtml = recentPredictions.map((r) => {
      const pred = r.response.prediction;
      const cap = r.response.capacity;
      const title = r.title || `${r.input.date} (${String(r.input.hour).padStart(2, '0')}:00)`;
      const loc = r.input.latitude !== null && r.input.longitude !== null
        ? `${Number(r.input.latitude).toFixed(4)}, ${Number(r.input.longitude).toFixed(4)}`
        : 'City-wide';
      return `
        <tr>
          <td>${escapeHtml(title)}</td>
          <td>${escapeHtml(loc)}</td>
          <td>${escapeHtml(pred.predicted_hourly_bicycle_trips)}</td>
          <td>${escapeHtml(pred.demand_profile)}</td>
          <td>${recBadge(cap.recommendation)}</td>
          <td>${escapeHtml(formatDate(r.createdAt))}</td>
          <td><a href="/prediction-details?id=${encodeURIComponent(r.id)}" class="btn btn-secondary btn-sm">Details</a></td>
        </tr>`;
    }).join('');

    recentBox.innerHTML = `
      <table>
        <thead>
          <tr><th>Title / Target</th><th>Location</th><th>Trips / hr</th><th>Demand Profile</th><th>Recommendation</th><th>Created</th><th>Actions</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>`;
  } catch (err) {
    showAlert(alertBox, err.message, 'error', err.details);
  }
});
