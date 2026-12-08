(function initCommon(root) {
  const BERGEN_AREA = {
    minLat: 60.329031,
    maxLat: 60.435343,
    minLng: 5.254627,
    maxLng: 5.385202
  };

  function escapeHtml(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      method: options.method || 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || data?.success === false) {
      const err = new Error(data?.error?.message || `Request failed (${res.status})`);
      err.status = res.status;
      err.details = data?.error?.details;
      throw err;
    }
    return data;
  }

  function showAlert(el, message, type = 'error', details = null) {
    if (!el) return;
    let html = `<div>${escapeHtml(message)}</div>`;
    if (Array.isArray(details) && details.length > 0) {
      const items = details
        .map((d) => `<li>${escapeHtml(d.field ? `${d.field}: ${d.message}` : d.message || d)}</li>`)
        .join('');
      html += `<ul style="margin:0.4rem 0 0;padding-left:1.2rem">${items}</ul>`;
    }
    el.className = `alert alert-${type}`;
    el.innerHTML = html;
  }

  function hideAlert(el) {
    if (!el) return;
    el.innerHTML = '';
    el.className = 'alert hidden';
  }

  function formatDate(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString();
  }

  function recBadge(rec) {
    if (!rec) return '<span class="badge">-</span>';
    const cls = rec.startsWith('Increase')
      ? 'badge badge-warning'
      : rec.startsWith('Reduce')
        ? 'badge badge-primary'
        : 'badge badge-success';
    return `<span class="${cls}">${escapeHtml(rec)}</span>`;
  }

  function renderHeader(activePath) {
    const header = document.getElementById('app-header');
    if (!header) return;
    const links = [
      ['/dashboard', 'Dashboard'],
      ['/predict', 'Make Prediction'],
      ['/history', 'Prediction History'],
      ['/admin/users', 'Manage Users']
    ];
    header.innerHTML = `
      <div class="header-inner">
        <a href="/" class="brand">
          <span class="brand-mark">SM</span>
          <span>Smart Mobility</span>
        </a>
        <nav class="nav-links">
          ${links
            .map(
              ([href, label]) =>
                `<a href="${href}" class="nav-link${activePath === href ? ' active' : ''}">${label}</a>`
            )
            .join('')}
        </nav>
        <span class="badge badge-danger">Admin Workspace</span>
      </div>`;
  }

  function isWithinTrainedArea(lat, lng, bounds = BERGEN_AREA) {
    return (
      typeof lat === 'number' &&
      typeof lng === 'number' &&
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= bounds.minLat &&
      lat <= bounds.maxLat &&
      lng >= bounds.minLng &&
      lng <= bounds.maxLng
    );
  }

  function parseCoordinatePair(rawLat, rawLng) {
    const latStr = String(rawLat ?? '').trim();
    const lngStr = String(rawLng ?? '').trim();
    if (!latStr && !lngStr) return { valid: true, empty: true, latitude: null, longitude: null };
    if (!latStr || !lngStr) {
      return { valid: false, empty: false, error: 'Both Latitude and Longitude must be provided together.' };
    }
    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      return { valid: false, empty: false, error: 'Latitude must be between -90 and 90.' };
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      return { valid: false, empty: false, error: 'Longitude must be between -180 and 180.' };
    }
    return {
      valid: true,
      empty: false,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6))
    };
  }

  const exported = {
    BERGEN_AREA,
    escapeHtml,
    api,
    showAlert,
    hideAlert,
    formatDate,
    recBadge,
    renderHeader,
    isWithinTrainedArea,
    parseCoordinatePair
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.SM = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
