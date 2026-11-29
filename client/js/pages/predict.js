(function initPredictPage() {
  const { api, ui } = window.SM;

  document.addEventListener('DOMContentLoaded', async () => {
    const user = await ui.requireAuth(['Operator', 'Admin'], '/predict');
    if (!user) return;

    const form = document.getElementById('predict-form');
    const alertBox = document.getElementById('predict-alert');
    const submitBtn = document.getElementById('predict-submit');

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      ui.hideAlert(alertBox);

      const temperature = Number.parseFloat(form.temperature.value);
      const minTemperature = Number.parseFloat(form.min_temperature.value);
      const maxTemperature = Number.parseFloat(form.max_temperature.value);

      if (minTemperature > maxTemperature) {
        ui.showAlert(alertBox, 'Daily Min Temp must not exceed Daily Max Temp.', 'error');
        return;
      }
      if (temperature < minTemperature || temperature > maxTemperature) {
        ui.showAlert(alertBox, 'Temperature must fall between Daily Min Temp and Daily Max Temp.', 'error');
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
