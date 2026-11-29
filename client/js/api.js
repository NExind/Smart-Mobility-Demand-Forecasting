(function initApiModule(global) {
  async function apiRequest(path, options = {}) {
    const fetchOptions = {
      method: options.method || 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {})
      }
    };

    if (options.body !== undefined) {
      fetchOptions.body = JSON.stringify(options.body);
    }

    let response;
    try {
      response = await fetch(path, fetchOptions);
    } catch {
      const netErr = new Error('Network error: unable to reach the application server.');
      netErr.status = 0;
      throw netErr;
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok || (payload && payload.success === false)) {
      const msg =
        (payload && payload.error && payload.error.message) ||
        `Request failed with status ${response.status}`;
      const err = new Error(msg);
      err.status = response.status;
      err.code = payload && payload.error ? payload.error.code : 'REQUEST_ERROR';
      err.details = payload && payload.error ? payload.error.details : undefined;
      throw err;
    }

    return payload;
  }

  function buildQueryString(params = {}) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && String(value).trim() !== '') {
        searchParams.set(key, String(value).trim());
      }
    });
    const qs = searchParams.toString();
    return qs ? `?${qs}` : '';
  }

  const api = {
    // Health
    getHealth: () => apiRequest('/api/health'),

    // Auth
    register: (data) => apiRequest('/api/auth/register', { method: 'POST', body: data }),
    login: (data) => apiRequest('/api/auth/login', { method: 'POST', body: data }),
    logout: () => apiRequest('/api/auth/logout', { method: 'POST' }),
    getMe: () => apiRequest('/api/auth/me'),
    updateProfile: (data) => apiRequest('/api/auth/me', { method: 'PATCH', body: data }),

    // Predictions (Operator / Admin)
    getDashboardSummary: () => apiRequest('/api/predictions/dashboard-summary'),
    createPrediction: (data) => apiRequest('/api/predictions', { method: 'POST', body: data }),
    listPredictions: (params) => apiRequest(`/api/predictions${buildQueryString(params)}`),
    getPrediction: (id) => apiRequest(`/api/predictions/${encodeURIComponent(id)}`),
    updatePrediction: (id, data) =>
      apiRequest(`/api/predictions/${encodeURIComponent(id)}`, { method: 'PATCH', body: data }),
    deletePrediction: (id) =>
      apiRequest(`/api/predictions/${encodeURIComponent(id)}`, { method: 'DELETE' }),

    // Rider simplified interface
    getRiderInsights: () => apiRequest('/api/rider/insights'),
    estimateRiderDemand: (data) => apiRequest('/api/rider/estimate', { method: 'POST', body: data }),

    // Admin management
    listUsers: (params) => apiRequest(`/api/admin/users${buildQueryString(params)}`),
    updateUserRole: (id, role) =>
      apiRequest(`/api/admin/users/${encodeURIComponent(id)}/role`, {
        method: 'PATCH',
        body: { role }
      }),
    updateUserStatus: (id, isActive) =>
      apiRequest(`/api/admin/users/${encodeURIComponent(id)}/status`, {
        method: 'PATCH',
        body: { isActive }
      })
  };

  global.SM = global.SM || {};
  global.SM.api = api;
})(window);
