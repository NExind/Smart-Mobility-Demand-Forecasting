(function initCoordinateUtils(root) {
  function isFiniteCoord(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function formatCoord(value) {
    return Number(value).toFixed(6);
  }

  function parseCoordinatePair(rawLat, rawLng) {
    const latStr = rawLat === undefined || rawLat === null ? '' : String(rawLat).trim();
    const lngStr = rawLng === undefined || rawLng === null ? '' : String(rawLng).trim();

    if (!latStr && !lngStr) {
      return { valid: true, empty: true, latitude: null, longitude: null };
    }

    if (!latStr || !lngStr) {
      return {
        valid: false,
        empty: false,
        error: 'Both Latitude and Longitude must be provided together (or clear both fields).'
      };
    }

    const lat = Number(latStr);
    const lng = Number(lngStr);

    if (!isFiniteCoord(lat) || lat < -90 || lat > 90) {
      return {
        valid: false,
        empty: false,
        error: 'Latitude must be a finite number between -90 and 90.'
      };
    }

    if (!isFiniteCoord(lng) || lng < -180 || lng > 180) {
      return {
        valid: false,
        empty: false,
        error: 'Longitude must be a finite number between -180 and 180.'
      };
    }

    return {
      valid: true,
      empty: false,
      latitude: Number(lat.toFixed(6)),
      longitude: Number(lng.toFixed(6))
    };
  }

  const exported = {
    formatCoord,
    parseCoordinatePair
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.SM = root.SM || {};
    root.SM.coords = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
