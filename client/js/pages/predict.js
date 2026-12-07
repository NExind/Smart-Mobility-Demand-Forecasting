(function initPredictPage() {
  const { api, ui, coords } = window.SM;

  const DEFAULT_CENTER = [60.3913, 5.3221];
  const DEFAULT_ZOOM = 13;

  document.addEventListener('DOMContentLoaded', async () => {
    ui.renderAdminHeader('/predict');

    const form = document.getElementById('predict-form');
    const alertBox = document.getElementById('predict-alert');
    const submitBtn = document.getElementById('predict-submit');
    const userSelect = document.getElementById('userId');
    const latInput = document.getElementById('latitude');
    const lngInput = document.getElementById('longitude');
    const mapContainer = document.getElementById('prediction-map');
    const mapStatus = document.getElementById('map-selection-status');
    const centerBergenBtn = document.getElementById('center-bergen-btn');
    const clearCoordsBtn = document.getElementById('clear-coords-btn');

    let map = null;
    let marker = null;

    function updateStatus(lat, lng) {
      if (lat === null || lng === null) {
        mapStatus.textContent = 'No custom pin selected yet.';
      } else {
        mapStatus.textContent = `Selected location: ${coords.formatCoord(lat)}, ${coords.formatCoord(lng)}`;
      }
    }

    function setMarkerLocation(lat, lng, { pan = false, syncInputs = true } = {}) {
      if (syncInputs) {
        latInput.value = coords.formatCoord(lat);
        lngInput.value = coords.formatCoord(lng);
      }
      updateStatus(lat, lng);

      if (!map || typeof window.L === 'undefined') return;
      if (marker) {
        marker.setLatLng([lat, lng]);
      } else {
        marker = window.L.marker([lat, lng]).addTo(map);
      }
      marker.bindPopup(`Lat: ${coords.formatCoord(lat)}<br>Lng: ${coords.formatCoord(lng)}`);
      if (pan) {
        map.setView([lat, lng], Math.max(map.getZoom(), DEFAULT_ZOOM));
      }
    }

    function clearLocation() {
      latInput.value = '';
      lngInput.value = '';
      updateStatus(null, null);
      if (map && marker) {
        map.removeLayer(marker);
        marker = null;
      }
    }

    if (mapContainer && typeof window.L !== 'undefined') {
      map = window.L.map(mapContainer, { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM });
      window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      }).addTo(map);

      map.on('click', (event) => {
        const { lat, lng } = event.latlng;
        setMarkerLocation(lat, lng, { pan: false, syncInputs: true });
      });

      window.setTimeout(() => {
        map.invalidateSize();
      }, 100);
    } else if (mapStatus) {
      mapStatus.textContent = 'Map library unavailable; enter coordinates manually below.';
    }

    function handleManualCoordinateEdit() {
      const parsed = coords.parseCoordinatePair(latInput.value, lngInput.value);
      if (parsed.empty) {
        if (map && marker) {
          map.removeLayer(marker);
          marker = null;
        }
        updateStatus(null, null);
        return;
      }
      if (parsed.valid) {
        setMarkerLocation(parsed.latitude, parsed.longitude, { pan: true, syncInputs: false });
      }
    }

    latInput.addEventListener('change', handleManualCoordinateEdit);
    lngInput.addEventListener('change', handleManualCoordinateEdit);

    centerBergenBtn.addEventListener('click', () => {
      setMarkerLocation(DEFAULT_CENTER[0], DEFAULT_CENTER[1], { pan: true, syncInputs: true });
    });

    clearCoordsBtn.addEventListener('click', () => {
      clearLocation();
    });

    // Load active user list for optional record attribution
    if (userSelect) {
      try {
        const usersRes = await api.listUsers({ isActive: true, limit: 100 });
        const users = usersRes.data || [];
        users.forEach((u) => {
          userSelect.appendChild(
            ui.el('option', { value: String(u.id), text: `${u.name} (${u.role})` })
          );
        });
      } catch {
        // Fallback silently to Default Primary Admin
      }
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const coordResult = coords.parseCoordinatePair(latInput.value, lngInput.value);
      if (!coordResult.valid) {
        ui.showAlert(alertBox, coordResult.error, 'error');
        return;
      }

      const temperature = Number.parseFloat(form.temperature.value);
      const minTemperature = Number.parseFloat(form.min_temperature.value);
      const maxTemperature = Number.parseFloat(form.max_temperature.value);

      if (minTemperature > maxTemperature) {
        ui.showAlert(alertBox, 'Daily Min Temp must not exceed Daily Max Temp.', 'error');
        return;
      }
      if (temperature < minTemperature || temperature > maxTemperature) {
        ui.showAlert(
          alertBox,
          'Temperature must fall between Daily Min Temp and Daily Max Temp.',
          'error'
        );
        return;
      }

      const payload = {
        date: form.date.value,
        hour: Number.parseInt(form.hour.value, 10),
        temperature,
        max_temperature: maxTemperature,
        min_temperature: minTemperature,
        wind_speed: Number.parseFloat(form.wind_speed.value),
        precipitation: Number.parseFloat(form.precipitation.value),
        humidity: Number.parseFloat(form.humidity.value),
        weather: Number.parseInt(form.weather.value, 10),
        sunshine: Number.parseFloat(form.sunshine.value),
        season: Number.parseInt(form.season.value, 10),
        is_holiday: Boolean(form.is_holiday.checked),
        title: form.title.value.trim(),
        notes: form.notes.value.trim()
      };

      if (!coordResult.empty) {
        payload.latitude = coordResult.latitude;
        payload.longitude = coordResult.longitude;
      }

      if (userSelect && userSelect.value) {
        payload.userId = Number.parseInt(userSelect.value, 10);
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Running ML Prediction...';

      try {
        const res = await api.createPrediction(payload);
        const recordId = res.data.prediction.id;
        window.location.href = `/results?id=${encodeURIComponent(recordId)}`;
      } catch (err) {
        ui.showAlert(alertBox, err.message, 'error', err.details);
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Generate Forecast';
      }
    });
  });
})();
