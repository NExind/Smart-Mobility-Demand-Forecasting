(function initRiderPage() {
  const { api, ui } = window.SM;

  function renderStationsTable(container, stations) {
    ui.clearEl(container);
    if (!stations || stations.length === 0) {
      container.appendChild(
        ui.el('div', { className: 'empty-state', text: 'No station demand estimates available yet.' })
      );
      return;
    }

    const table = ui.el('table');
    table.appendChild(
      ui.el('thead', {}, [
        ui.el('tr', {}, [
          ui.el('th', { text: 'Station' }),
          ui.el('th', { text: 'Expected Pickups / hr' }),
          ui.el('th', { text: 'Share' })
        ])
      ])
    );

    const tbody = ui.el('tbody');
    stations.forEach((st) => {
      tbody.appendChild(
        ui.el('tr', {}, [
          ui.el('td', { text: st.station_name }),
          ui.el('td', { text: String(st.expected_pickups) }),
          ui.el('td', { text: `${st.historical_share_pct}%` })
        ])
      );
    });
    table.appendChild(tbody);
    container.appendChild(table);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await ui.requireAuth(['Rider', 'Operator', 'Admin'], '/rider');
    if (!user) return;

    const alertBox = document.getElementById('rider-alert');
    const latestLevel = document.getElementById('rider-latest-level');
    const latestContext = document.getElementById('rider-latest-context');
    const avgTrips = document.getElementById('rider-avg-trips');
    const countEl = document.getElementById('rider-count');
    const stationsWrap = document.getElementById('rider-stations-wrap');
    const recentWrap = document.getElementById('rider-recent-wrap');

    try {
      const res = await api.getRiderInsights();
      const data = res.data;

      countEl.textContent = String(data.summary.recentForecastCount);
      avgTrips.textContent = String(data.summary.averageExpectedTrips);

      if (data.hasData && data.latestForecast) {
        latestLevel.textContent = data.latestForecast.demand.demand_level;
        latestContext.textContent = `${data.latestForecast.input.day_name}, ${data.latestForecast.input.date} (${String(data.latestForecast.input.hour).padStart(2, '0')}:00) — ~${data.latestForecast.demand.predicted_hourly_bicycle_trips} trips`;
        renderStationsTable(stationsWrap, data.latestForecast.station_estimates);

        ui.clearEl(recentWrap);
        const recentTable = ui.el('table');
        recentTable.appendChild(
          ui.el('thead', {}, [
            ui.el('tr', {}, [
              ui.el('th', { text: 'Date & Hour' }),
              ui.el('th', { text: 'Day' }),
              ui.el('th', { text: 'Demand Level' }),
              ui.el('th', { text: 'Expected City Trips/hr' })
            ])
          ])
        );
        const tbody = ui.el('tbody');
        data.recentForecasts.forEach((f) => {
          tbody.appendChild(
            ui.el('tr', {}, [
              ui.el('td', { text: `${f.input.date} ${String(f.input.hour).padStart(2, '0')}:00` }),
              ui.el('td', { text: f.input.day_name }),
              ui.el('td', { text: f.demand.demand_level }),
              ui.el('td', { text: String(f.demand.predicted_hourly_bicycle_trips) })
            ])
          );
        });
        recentTable.appendChild(tbody);
        recentWrap.appendChild(recentTable);
      } else {
        latestLevel.textContent = 'No Data';
        latestContext.textContent = 'Use the quick estimator or wait for operator forecasts.';
        renderStationsTable(stationsWrap, []);
        recentWrap.appendChild(
          ui.el('div', { className: 'empty-state', text: 'No published network forecasts recorded yet.' })
        );
      }
    } catch (err) {
      ui.showAlert(alertBox, err.message, 'error');
    }

    const estForm = document.getElementById('rider-estimate-form');
    const estBtn = document.getElementById('rider-est-btn');
    const estResult = document.getElementById('rider-estimate-result');

    estForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const temperature = Number.parseFloat(estForm.temperature.value);
      const minTemperature = Number.parseFloat(estForm.min_temperature.value);
      const maxTemperature = Number.parseFloat(estForm.max_temperature.value);

      if (minTemperature > maxTemperature || temperature < minTemperature || temperature > maxTemperature) {
        ui.showAlert(
          alertBox,
          'Temperature values must satisfy Min Temp <= Temperature <= Max Temp.',
          'error'
        );
        return;
      }

      estBtn.disabled = true;
      estBtn.textContent = 'Estimating...';

      try {
        const res = await api.estimateRiderDemand({
          date: estForm.date.value,
          hour: Number.parseInt(estForm.hour.value, 10),
          temperature,
          min_temperature: minTemperature,
          max_temperature: maxTemperature,
          season: Number.parseInt(estForm.season.value, 10),
          humidity: Number.parseFloat(estForm.humidity.value),
          wind_speed: Number.parseFloat(estForm.wind_speed.value),
          precipitation: Number.parseFloat(estForm.precipitation.value),
          sunshine: Number.parseFloat(estForm.sunshine.value),
          weather: Number.parseInt(estForm.weather.value, 10),
          is_holiday: Boolean(estForm.is_holiday.checked)
        });

        const fc = res.data.forecast;
        ui.clearEl(estResult);
        estResult.className = 'alert alert-info';
        estResult.appendChild(
          ui.el('strong', {
            text: `Estimated Demand: ${fc.demand.demand_level} (~${fc.demand.predicted_hourly_bicycle_trips} trips/hr on ${fc.input.day_name})`
          })
        );
        if (fc.station_estimates && fc.station_estimates.length > 0) {
          const topSummary = fc.station_estimates
            .slice(0, 3)
            .map((s) => `${s.station_name} (${s.expected_pickups})`)
            .join(', ');
          estResult.appendChild(
            ui.el('div', { text: `Top busiest stations: ${topSummary}` })
          );
        }
        renderStationsTable(stationsWrap, fc.station_estimates);
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        estBtn.disabled = false;
        estBtn.textContent = 'Check Expected Demand';
      }
    });
  });
})();
