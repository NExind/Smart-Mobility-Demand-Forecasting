const { HttpError } = require('./validate');

function getMlBaseUrl() {
  return String(process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
}

async function predictDemand(payload) {
  const baseUrl = getMlBaseUrl();
  const timeoutMs = Number.parseInt(process.env.ML_REQUEST_TIMEOUT_MS || '15000', 10) || 15000;
  const token = String(process.env.ML_SERVICE_TOKEN || '').trim();

  const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (token) headers['X-ML-Service-Token'] = token;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let res;
  let data;
  try {
    try {
      res = await fetch(`${baseUrl}/predict`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: controller.signal
      });
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') {
        throw new HttpError(504, `ML service timed out after ${timeoutMs}ms`, 'ML_SERVICE_TIMEOUT');
      }
      throw new HttpError(503, 'ML prediction service is unavailable', 'ML_SERVICE_UNAVAILABLE');
    }

    try {
      data = await res.json();
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') {
        throw new HttpError(504, `ML service timed out after ${timeoutMs}ms`, 'ML_SERVICE_TIMEOUT');
      }
      if (res.status === 503) throw new HttpError(503, 'ML service unavailable', 'ML_SERVICE_UNAVAILABLE');
      throw new HttpError(502, 'ML service returned an invalid response', 'ML_INVALID_RESPONSE');
    }
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new HttpError(502, 'ML service authentication failed', 'ML_INVALID_RESPONSE');
    }
    const detail = typeof data?.detail === 'string' ? data.detail : `ML service returned HTTP ${res.status}`;
    if (res.status === 400 || res.status === 422) {
      throw new HttpError(422, detail, 'VALIDATION_ERROR');
    }
    if (res.status === 503) {
      throw new HttpError(503, detail, 'ML_SERVICE_UNAVAILABLE');
    }
    throw new HttpError(502, detail, 'ML_INVALID_RESPONSE');
  }

  const validShape =
    data?.prediction &&
    typeof data.prediction.predicted_hourly_bicycle_trips === 'number' &&
    data?.baseline &&
    data?.capacity &&
    Array.isArray(data?.station_allocation?.top_stations);

  if (!validShape) {
    throw new HttpError(502, 'ML service returned an incomplete prediction payload', 'ML_INVALID_RESPONSE');
  }

  return data;
}

async function checkMLHealth() {
  const baseUrl = getMlBaseUrl();
  try {
    const res = await fetch(`${baseUrl}/health`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(3000)
    });
    const data = await res.json();
    return { reachable: res.ok, ...data };
  } catch {
    return { reachable: false, status: 'unreachable', model_loaded: false };
  }
}

module.exports = {
  predictDemand,
  checkMLHealth
};
