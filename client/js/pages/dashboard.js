(function initDashboardPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/dashboard');

    const alertBox = document.getElementById('dashboard-alert');
    const healthBox = document.getElementById('health-status');

    try {
      const healthRes = await api.getHealth();
      const health = healthRes.data;
      ui.clearEl(healthBox);
      healthBox.appendChild(
        ui.el('span', {
          className: health.database.connected ? 'badge badge-success' : 'badge badge-danger',
          text: `MySQL: ${health.database.state}${health.database.database ? ` (${health.database.database})` : ''}`
        })
      );
      healthBox.appendChild(
        ui.el('span', {
          className:
            health.mlService.reachable && health.mlService.modelLoaded
              ? 'badge badge-success'
              : 'badge badge-warning',
          text: `Python ML Service: ${
            health.mlService.reachable
              ? health.mlService.modelLoaded
                ? 'ready'
                : 'model not loaded'
              : 'unreachable'
          }`
        })
      );
    } catch {
      ui.clearEl(healthBox);
      healthBox.appendChild(
        ui.el('span', { className: 'badge badge-danger', text: 'Health check unavailable' })
      );
    }

    try {
      const summaryRes = await api.getDashboardSummary();
      const { summary, usersSummary, recentPredictions } = summaryRes.data;

      document.getElementById('kpi-total').textContent = String(summary.totalPredictions);
      document.getElementById('kpi-avg').textContent = String(summary.averagePredictedDemand);
      document.getElementById('kpi-peak').textContent = String(summary.peakPredictedDemand);
      document.getElementById('kpi-increase').textContent = String(summary.increaseRecommendations);

      if (usersSummary) {
        document.getElementById('kpi-users').textContent = String(usersSummary.totalUsers);
        document.getElementById('kpi-users-meta').textContent =
          `${usersSummary.activeUsers} active, ${usersSummary.inactiveUsers} deactivated`;
      }

      const recentContainer = document.getElementById('recent-container');
      ui.clearEl(recentContainer);

      if (!recentPredictions || recentPredictions.length === 0) {
        recentContainer.appendChild(
          ui.el('div', { className: 'empty-state' }, [
            ui.el('p', { text: 'No prediction records saved yet.' }),
            ui.el('a', {
              href: '/predict',
              className: 'btn btn-primary btn-sm',
              text: 'Generate First Prediction'
            })
          ])
        );
        return;
      }

      const table = ui.el('table');
      table.appendChild(
        ui.el('thead', {}, [
          ui.el('tr', {}, [
            ui.el('th', { text: 'Title / Target' }),
            ui.el('th', { text: 'Location' }),
            ui.el('th', { text: 'Trips / hr' }),
            ui.el('th', { text: 'Demand Profile' }),
            ui.el('th', { text: 'Recommendation' }),
            ui.el('th', { text: 'Created' }),
            ui.el('th', { text: 'Actions' })
          ])
        ])
      );

      const tbody = ui.el('tbody');
      recentPredictions.forEach((rec) => {
        const pred = rec.response?.prediction || {};
        const cap = rec.response?.capacity || {};
        const displayTitle =
          rec.title || `${rec.input?.date} (${String(rec.input?.hour).padStart(2, '0')}:00)`;
        const locText =
          rec.input?.latitude !== null &&
          rec.input?.latitude !== undefined &&
          rec.input?.longitude !== null &&
          rec.input?.longitude !== undefined
            ? `${Number(rec.input.latitude).toFixed(4)}, ${Number(rec.input.longitude).toFixed(4)}`
            : 'City-wide';

        tbody.appendChild(
          ui.el('tr', {}, [
            ui.el('td', { text: displayTitle }),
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
            ui.el('td', {}, [
              ui.el('a', {
                href: `/prediction-details?id=${encodeURIComponent(rec.id)}`,
                className: 'btn btn-secondary btn-sm',
                text: 'Details'
              })
            ])
          ])
        );
      });
      table.appendChild(tbody);
      recentContainer.appendChild(table);
    } catch (err) {
      ui.showAlert(alertBox, err.message, 'error', err.details);
    }
  });
})();
