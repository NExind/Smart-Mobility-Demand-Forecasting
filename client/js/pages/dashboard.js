(function initDashboardPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await ui.requireAuth(null, '/dashboard');
    if (!user) return;

    const subtitle = document.getElementById('welcome-subtitle');
    const quickActions = document.getElementById('quick-actions');
    const alertBox = document.getElementById('dashboard-alert');
    const healthBox = document.getElementById('health-status');

    subtitle.textContent = `Signed in as ${user.name} (${user.email}) — Role: ${user.role}`;

    if (user.role === 'Operator' || user.role === 'Admin') {
      quickActions.appendChild(ui.el('a', { href: '/predict', className: 'btn btn-primary', text: '+ Make Prediction' }));
      quickActions.appendChild(ui.el('a', { href: '/history', className: 'btn btn-secondary', text: 'History' }));
    }
    if (user.role === 'Admin') {
      quickActions.appendChild(ui.el('a', { href: '/admin/users', className: 'btn btn-secondary', text: 'Manage Users' }));
    }
    if (user.role === 'Rider') {
      quickActions.appendChild(ui.el('a', { href: '/rider', className: 'btn btn-primary', text: 'Rider Insights' }));
    }

    // Load system health
    try {
      const healthRes = await api.getHealth();
      const health = healthRes.data;
      ui.clearEl(healthBox);
      healthBox.appendChild(
        ui.el('span', {
          className: health.database.connected ? 'badge badge-success' : 'badge badge-danger',
          text: `MongoDB: ${health.database.state}`
        })
      );
      healthBox.appendChild(
        ui.el('span', {
          className: health.mlService.reachable && health.mlService.modelLoaded
            ? 'badge badge-success'
            : 'badge badge-warning',
          text: `Python ML Service: ${health.mlService.reachable ? (health.mlService.modelLoaded ? 'ready' : 'model not loaded') : 'unreachable'}`
        })
      );
    } catch {
      ui.clearEl(healthBox);
      healthBox.appendChild(ui.el('span', { className: 'badge badge-danger', text: 'Health check unavailable' }));
    }

    if (user.role === 'Rider') {
      document.getElementById('rider-redirect-card').classList.remove('hidden');
      return;
    }

    const operatorKpis = document.getElementById('operator-kpis');
    operatorKpis.classList.remove('hidden');

    try {
      const summaryRes = await api.getDashboardSummary();
      const { scope, summary, recentPredictions } = summaryRes.data;

      document.getElementById('kpi-total').textContent = String(summary.totalPredictions);
      document.getElementById('kpi-scope').textContent =
        scope === 'system' ? 'System-wide records' : 'Your personal forecasts';
      document.getElementById('kpi-avg').textContent = String(summary.averagePredictedDemand);
      document.getElementById('kpi-peak').textContent = String(summary.peakPredictedDemand);
      document.getElementById('kpi-increase').textContent = String(summary.increaseRecommendations);

      const recentContainer = document.getElementById('recent-container');
      ui.clearEl(recentContainer);

      if (!recentPredictions || recentPredictions.length === 0) {
        recentContainer.appendChild(
          ui.el('div', { className: 'empty-state' }, [
            ui.el('p', { text: 'No prediction records saved yet.' }),
            ui.el('a', { href: '/predict', className: 'btn btn-primary btn-sm', text: 'Generate First Prediction' })
          ])
        );
        return;
      }

      const table = ui.el('table');
      table.appendChild(
        ui.el('thead', {}, [
          ui.el('tr', {}, [
            ui.el('th', { text: 'Title / Target' }),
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
        const displayTitle = rec.title || `${rec.input?.date} (${String(rec.input?.hour).padStart(2, '0')}:00)`;
        tbody.appendChild(
          ui.el('tr', {}, [
            ui.el('td', { text: displayTitle }),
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
