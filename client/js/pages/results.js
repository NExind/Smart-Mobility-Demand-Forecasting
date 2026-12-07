(function initResultsPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/predict');

    const params = new URLSearchParams(window.location.search);
    const id = params.get('id');
    const alertBox = document.getElementById('results-alert');
    const subtitle = document.getElementById('results-subtitle');
    const actions = document.getElementById('results-actions');

    if (!id) {
      subtitle.textContent = 'No prediction ID selected.';
      ui.showAlert(
        alertBox,
        'Open a prediction from Prediction History or generate a new forecast first.',
        'info'
      );
      return;
    }

    actions.prepend(
      ui.el('a', {
        href: `/prediction-details?id=${encodeURIComponent(id)}`,
        className: 'btn btn-secondary',
        text: 'Edit Title / Notes & View Input'
      })
    );

    try {
      const res = await api.getPrediction(id);
      const record = res.data.prediction;
      const ml = record.response;

      subtitle.textContent = record.title
        ? `${record.title} — ${ml.input.day_name}, ${ml.input.date} at ${String(ml.input.hour).padStart(2, '0')}:00`
        : `${ml.input.day_name}, ${ml.input.date} at ${String(ml.input.hour).padStart(2, '0')}:00`;

      if (Array.isArray(ml.warnings) && ml.warnings.length > 0) {
        const warnBox = document.getElementById('warnings-box');
        ui.showAlert(warnBox, 'Model Advisory Warnings:', 'warning', ml.warnings.map((w) => ({ message: w })));
      }

      document.getElementById('res-trips').textContent = String(ml.prediction.predicted_hourly_bicycle_trips);
      document.getElementById('res-context').textContent = `${ml.input.day_name}${ml.input.is_weekend ? ' (Weekend)' : ' (Weekday)'}`;

      document.getElementById('res-capacity').textContent = `${ml.capacity.recommended_concurrent_capacity} bikes`;
      document.getElementById('res-concurrent').textContent =
        `Concurrent: ${ml.capacity.estimated_concurrent_bicycles} (+${ml.capacity.safety_buffer_pct}% buffer, ${ml.capacity.mean_trip_duration_minutes}m avg trip)`;

      const sign = ml.baseline.difference_from_baseline_pct > 0 ? '+' : '';
      document.getElementById('res-diff').textContent = `${sign}${ml.baseline.difference_from_baseline_pct}%`;
      document.getElementById('res-baseline').textContent = `Weekday-hour baseline: ${ml.baseline.weekday_hour_baseline_demand} trips`;

      document.getElementById('res-profile').textContent = ml.prediction.demand_profile;
      document.getElementById('res-profile-avg').textContent = `Profile mean: ${ml.prediction.profile_average_demand} trips/hr`;

      const recHolder = document.getElementById('res-rec-badge');
      ui.clearEl(recHolder);
      recHolder.appendChild(
        ui.el('span', {
          className: ui.getRecommendationBadgeClass(ml.capacity.recommendation),
          text: ml.capacity.recommendation
        })
      );
      document.getElementById('res-profile-desc').textContent = ml.prediction.profile_description || '';

      const locEl = document.getElementById('res-location-value');
      if (locEl) {
        const hasCoords =
          record.input.latitude !== null &&
          record.input.latitude !== undefined &&
          record.input.longitude !== null &&
          record.input.longitude !== undefined;
        locEl.textContent = hasCoords
          ? `Latitude ${Number(record.input.latitude).toFixed(6)}, Longitude ${Number(record.input.longitude).toFixed(6)} — stored for location context only (city-wide ML model uses weather and calendar inputs).`
          : 'No custom coordinates provided (city-wide Bergen prediction).';
      }

      document.getElementById('res-station-method').textContent = ml.station_allocation.method || '';
      const tableWrap = document.getElementById('stations-table-wrap');
      ui.clearEl(tableWrap);

      const table = ui.el('table');
      table.appendChild(
        ui.el('thead', {}, [
          ui.el('tr', {}, [
            ui.el('th', { text: 'Station' }),
            ui.el('th', { text: 'Historical Share' }),
            ui.el('th', { text: 'Expected Pickups' }),
            ui.el('th', { text: 'Distribution' })
          ])
        ])
      );

      const tbody = ui.el('tbody');
      (ml.station_allocation.top_stations || []).forEach((st) => {
        const barFill = ui.el('div', { className: 'bar-fill' });
        barFill.style.width = `${Math.min(100, Math.max(2, Number(st.historical_share_pct) * 4))}%`;

        tbody.appendChild(
          ui.el('tr', {}, [
            ui.el('td', { text: `${st.station_name} (#${st.station_id})` }),
            ui.el('td', { text: `${st.historical_share_pct}%` }),
            ui.el('td', { text: String(st.expected_pickups) }),
            ui.el('td', {}, [ui.el('div', { className: 'bar-track' }, [barFill])])
          ])
        );
      });

      if (ml.station_allocation.remaining_stations) {
        const rem = ml.station_allocation.remaining_stations;
        tbody.appendChild(
          ui.el('tr', {}, [
            ui.el('td', { text: 'Remaining Network Stations' }),
            ui.el('td', { text: `${rem.share_pct}%` }),
            ui.el('td', { text: String(rem.expected_pickups) }),
            ui.el('td', { text: 'Rest of network' })
          ])
        );
      }

      table.appendChild(tbody);
      tableWrap.appendChild(table);

      if (ml.training_period) {
        document.getElementById('res-training-period').textContent =
          `Trained on ${ml.training_period.start} to ${ml.training_period.end}. Record saved at ${ui.formatDateTime(record.createdAt)}.`;
      }

      document.getElementById('results-body').classList.remove('hidden');
    } catch (err) {
      subtitle.textContent = 'Could not load prediction.';
      ui.showAlert(alertBox, err.message, 'error');
    }
  });
})();
