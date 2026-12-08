(function initMapHelper(global) {
  const { escapeHtml } = global.SM;

  const FALLBACK_BOUNDS = {
    minLat: 60.341031,
    maxLat: 60.423343,
    minLng: 5.278627,
    maxLng: 5.361202,
    paddedBounds: [
      [60.329031, 5.254627],
      [60.435343, 5.385202]
    ],
    center: [60.382187, 5.319915]
  };

  // Map normalized demand intensity [0..1] to green (125) -> yellow -> red (0)
  function heatColor(intensity) {
    const hue = Math.round((1 - Math.min(1, Math.max(0, intensity))) * 125);
    return `hsl(${hue}, 82%, 46%)`;
  }

  function createBergenMap(container, dataset, onClick) {
    if (!container || typeof window.L === 'undefined') return null;

    const bounds = dataset?.bounds || FALLBACK_BOUNDS;
    const maxBounds = window.L.latLngBounds(bounds.paddedBounds || FALLBACK_BOUNDS.paddedBounds);
    const fitBounds = window.L.latLngBounds([
      [bounds.minLat, bounds.minLng],
      [bounds.maxLat, bounds.maxLng]
    ]);

    const map = window.L.map(container, {
      center: bounds.center || FALLBACK_BOUNDS.center,
      zoom: 13,
      minZoom: 12,
      maxZoom: 18,
      maxBounds,
      maxBoundsViscosity: 1.0,
      worldCopyJump: false
    });

    window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      minZoom: 12,
      noWrap: true,
      bounds: maxBounds,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(map);

    map.fitBounds(fitBounds, { padding: [18, 18] });
    if (typeof onClick === 'function') map.on('click', onClick);
    window.setTimeout(() => map.invalidateSize(), 100);
    return map;
  }

  function createHeatmapController(container, dataset) {
    const map = createBergenMap(container, dataset);
    if (!map) return null;

    const layer = window.L.layerGroup().addTo(map);

    function update({ dow, hour, predictedTrips } = {}) {
      layer.clearLayers();
      const stations = dataset?.stations || [];
      const hasSlot = dow !== undefined && dow !== null && hour !== undefined && hour !== null;
      const slotMap = hasSlot ? dataset.slotShares?.[`${dow}_${hour}`] : null;

      const items = stations.map((st) => {
        const share = slotMap
          ? slotMap[String(st.id)] ?? st.globalShare * 0.1
          : st.globalShare;
        return {
          ...st,
          share,
          sharePct: Number((share * 100).toFixed(2)),
          expectedPickups:
            typeof predictedTrips === 'number'
              ? Number((predictedTrips * share).toFixed(2))
              : null
        };
      });

      const shares = items.map((i) => i.share);
      const minShare = Math.min(...shares);
      const span = Math.max(...shares, 1e-6) - minShare || 1;

      items.forEach((pt) => {
        const norm = (pt.share - minShare) / span;
        const intensity = Math.min(1, Math.max(0.1, Math.sqrt(Math.max(0, norm))));
        const color = heatColor(intensity);

        // Soft outer glow + crisp inner station dot
        window.L.circleMarker([pt.lat, pt.lng], {
          radius: 16,
          stroke: false,
          fillColor: color,
          fillOpacity: 0.24,
          interactive: false
        }).addTo(layer);

        const metric =
          pt.expectedPickups !== null
            ? `Expected: ${pt.expectedPickups} trips/hr (${pt.sharePct}% share)`
            : `Training departures: ${pt.trips.toLocaleString()} (${pt.sharePct}% share)`;

        window.L.circleMarker([pt.lat, pt.lng], {
          radius: 5,
          color: '#ffffff',
          weight: 1,
          fillColor: color,
          fillOpacity: 0.92
        })
          .bindTooltip(`<strong>${escapeHtml(pt.name)}</strong> (#${pt.id})<br>${escapeHtml(metric)}`, {
            direction: 'top'
          })
          .addTo(layer);
      });

      return items;
    }

    return { map, update };
  }

  function renderLegend(container, summary = '') {
    if (!container) return;
    container.innerHTML = `
      <div class="heatmap-legend">
        <span class="legend-label legend-low">Low Demand (Green)</span>
        <div class="legend-gradient"></div>
        <span class="legend-label legend-high">High Demand (Red)</span>
      </div>
      ${summary ? `<p class="form-hint">${escapeHtml(summary)}</p>` : ''}`;
  }

  global.SM.map = {
    FALLBACK_BOUNDS,
    createBergenMap,
    createHeatmapController,
    renderLegend
  };
})(window);
