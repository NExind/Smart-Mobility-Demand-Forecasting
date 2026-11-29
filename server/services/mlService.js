const { config } = require('../config/env');
const {
  BadGatewayError,
  GatewayTimeoutError,
  ServiceUnavailableError,
  ValidationError
} = require('../utils/errors');

function extractFastApiDetail(body) {
  if (!body || typeof body !== 'object') return null;
  if (typeof body.detail === 'string') return body.detail;
  if (Array.isArray(body.detail)) {
    return body.detail
      .map((item) => {
        const loc = Array.isArray(item.loc) ? item.loc.slice(1).join('.') : '';
        return loc ? `${loc}: ${item.msg}` : item.msg;
      })
      .filter(Boolean)
      .join('; ');
  }
  if (typeof body.message === 'string') return body.message;
  return null;
}

function validateMLResponseShape(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return false;
  }

  const hasInput = data.input && typeof data.input === 'object';
  const hasPrediction =
    data.prediction &&
    typeof data.prediction === 'object' &&
    typeof data.prediction.predicted_hourly_bicycle_trips === 'number' &&
    Number.isFinite(data.prediction.predicted_hourly_bicycle_trips) &&
    typeof data.prediction.demand_profile === 'string';
  const hasBaseline =
    data.baseline &&
    typeof data.baseline === 'object' &&
    typeof data.baseline.weekday_hour_baseline_demand === 'number';
  const hasCapacity =
    data.capacity &&
    typeof data.capacity === 'object' &&
    typeof data.capacity.recommendation === 'string';
  const hasStations =
    data.station_allocation &&
    typeof data.station_allocation === 'object' &&
    Array.isArray(data.station_allocation.top_stations);

  return Boolean(hasInput && hasPrediction && hasBaseline && hasCapacity && hasStations);
}

async function predictDemand(payload) {
  const baseUrl = config.mlServiceUrl;
  if (!baseUrl) {
    throw new ServiceUnavailableError('ML service URL is not configured');
  }

  const serviceToken = config.mlServiceToken;
  if (config.isProduction && !serviceToken) {
    throw new ServiceUnavailableError('ML service authentication is not configured');
  }

  const controller = new AbortController();
  const timeoutMs = config.mlRequestTimeoutMs;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const requestHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  if (serviceToken) {
    requestHeaders['X-ML-Service-Token'] = serviceToken;
  }

  let response;
  let parsed;
  try {
    try {
      response = await fetch(`${baseUrl}/predict`, {
        method: 'POST',
        headers: requestHeaders,
        body: JSON.stringify(payload),
        signal: controller.signal
      });
    } catch (err) {
      if (controller.signal.aborted || (err && err.name === 'AbortError')) {
        throw new GatewayTimeoutError(`ML service timed out after ${timeoutMs}ms`);
      }
      throw new ServiceUnavailableError('ML prediction service is unavailable');
    }

    try {
      parsed = await response.json();
    } catch (err) {
      if (controller.signal.aborted || (err && err.name === 'AbortError')) {
        throw new GatewayTimeoutError(`ML service timed out after ${timeoutMs}ms`);
      }
      if (!response.ok && response.status === 503) {
        throw new ServiceUnavailableError('ML service unavailable');
      }
      if (response.status === 401 || response.status === 403) {
        throw new BadGatewayError('ML service authentication failed');
      }
      throw new BadGatewayError('ML service returned an invalid JSON response');
    }
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new BadGatewayError('ML service authentication failed');
    }
    const detail = extractFastApiDetail(parsed) || `ML service returned HTTP ${response.status}`;
    if (response.status === 422 || response.status === 400) {
      throw new ValidationError(detail);
    }
    if (response.status === 503) {
      throw new ServiceUnavailableError(detail);
    }
    throw new BadGatewayError(detail);
  }

  if (!validateMLResponseShape(parsed)) {
    throw new BadGatewayError('ML service returned an incomplete prediction payload');
  }

  return parsed;
}

async function checkMLHealth() {
  const baseUrl = config.mlServiceUrl;
  if (!baseUrl) {
    return { reachable: false, status: 'unconfigured' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch(`${baseUrl}/health`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    const data = await response.json();
    return {
      reachable: response.ok,
      httpStatus: response.status,
      ...data
    };
  } catch {
    return {
      reachable: false,
      status: 'unreachable'
    };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  predictDemand,
  checkMLHealth,
  validateMLResponseShape
};
