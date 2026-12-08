document.addEventListener('DOMContentLoaded', async () => {
  const { api, renderHeader, showAlert, hideAlert, parseCoordinatePair, isWithinTrainedArea, map } = window.SM;
  renderHeader('/predict');

  const form = document.getElementById('predict-form');
  const alertBox = document.getElementById('predict-alert');
  const submitBtn = document.getElementById('predict-submit');
  const userSelect = document.getElementById('userId');
  const latInput = document.getElementById('latitude');
  const lngInput = document.getElementById('longitude');
  const statusEl = document.getElementById('map-selection-status');

  let marker = null;
  const leafletMap = map.createBergenMap(
    document.getElementById('prediction-map'),
    { bounds: map.FALLBACK_BOUNDS },
    (e) => setLocation(e.latlng.lat, e.latlng.lng, { syncInputs: true, pan: false })
  );

  function setLocation(lat, lng, { syncInputs = true, pan = false } = {}) {
    if (lat === null || lng === null) {
      latInput.value = '';
      lngInput.value = '';
      statusEl.textContent = 'No custom pin selected yet.';
      if (leafletMap && marker) {
        leafletMap.removeLayer(marker);
        marker = null;
      }
      return;
    }

    if (syncInputs) {
      latInput.value = lat.toFixed(6);
      lngInput.value = lng.toFixed(6);
    }

    const inBergen = isWithinTrainedArea(lat, lng);
    statusEl.textContent = inBergen
      ? `Selected location: ${lat.toFixed(6)}, ${lng.toFixed(6)}`
      : `Selected location: ${lat.toFixed(6)}, ${lng.toFixed(6)} (outside trained Bergen bounds — manual coordinates kept)`;

    if (!leafletMap) return;
    if (!inBergen) {
      if (marker) {
        leafletMap.removeLayer(marker);
        marker = null;
      }
      return;
    }

    if (marker) {
      marker.setLatLng([lat, lng]);
    } else {
      marker = window.L.marker([lat, lng]).addTo(leafletMap);
    }
    marker.bindPopup(`Lat: ${lat.toFixed(6)}<br>Lng: ${lng.toFixed(6)}`);
    if (pan) leafletMap.panTo([lat, lng]);
  }

  function syncFromManualInputs() {
    const res = parseCoordinatePair(latInput.value, lngInput.value);
    if (res.empty) setLocation(null, null);
    else if (res.valid) setLocation(res.latitude, res.longitude, { syncInputs: false, pan: true });
  }

  latInput.addEventListener('change', syncFromManualInputs);
  lngInput.addEventListener('change', syncFromManualInputs);

  document.getElementById('center-bergen-btn').addEventListener('click', () => {
    if (!leafletMap) return;
    const b = map.FALLBACK_BOUNDS;
    leafletMap.fitBounds([[b.minLat, b.minLng], [b.maxLat, b.maxLng]], { padding: [18, 18] });
  });

  document.getElementById('clear-coords-btn').addEventListener('click', () => setLocation(null, null));

  // Populate active users dropdown
  try {
    const { data: users } = await api('/api/admin/users?isActive=true&limit=100');
    users.forEach((u) => {
      const opt = document.createElement('option');
      opt.value = u.id;
      opt.textContent = `${u.name} (${u.role})`;
      userSelect.appendChild(opt);
    });
  } catch {
    // Keep default primary admin fallback
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(alertBox);

    const coords = parseCoordinatePair(latInput.value, lngInput.value);
    if (!coords.valid) return showAlert(alertBox, coords.error, 'error');

    const temp = Number.parseFloat(form.temperature.value);
    const minTemp = Number.parseFloat(form.min_temperature.value);
    const maxTemp = Number.parseFloat(form.max_temperature.value);
    if (minTemp > maxTemp) return showAlert(alertBox, 'Daily Min Temp must not exceed Daily Max Temp.');
    if (temp < minTemp || temp > maxTemp) return showAlert(alertBox, 'Temperature must be between Daily Min Temp and Daily Max Temp.');

    const payload = {
      date: form.date.value,
      hour: Number.parseInt(form.hour.value, 10),
      temperature: temp,
      max_temperature: maxTemp,
      min_temperature: minTemp,
      wind_speed: Number.parseFloat(form.wind_speed.value),
      precipitation: Number.parseFloat(form.precipitation.value),
      humidity: Number.parseFloat(form.humidity.value),
      weather: Number.parseInt(form.weather.value, 10),
      sunshine: Number.parseFloat(form.sunshine.value),
      season: Number.parseInt(form.season.value, 10),
      is_holiday: form.is_holiday.checked,
      title: form.title.value.trim(),
      notes: form.notes.value.trim()
    };
    if (!coords.empty) {
      payload.latitude = coords.latitude;
      payload.longitude = coords.longitude;
    }
    if (userSelect.value) {
      payload.userId = Number.parseInt(userSelect.value, 10);
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Running ML Prediction...';
    try {
      const { data } = await api('/api/predictions', { method: 'POST', body: payload });
      window.location.href = `/results?id=${encodeURIComponent(data.prediction.id)}`;
    } catch (err) {
      showAlert(alertBox, err.message, 'error', err.details);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Generate Forecast';
    }
  });
});
