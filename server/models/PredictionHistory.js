const { query, withTransaction } = require('../config/db');

function formatIso(val) {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? String(val) : parsed.toISOString();
}

function parseJsonColumn(val, fallback) {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

function toMySqlDateTimeOrNull(isoValue) {
  if (!isoValue) return null;
  const parsed = new Date(isoValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

function serializePredictionRow(row, stations = []) {
  if (!row) return null;

  const warnings = parseJsonColumn(row.warnings_json, []);
  const profileStats = parseJsonColumn(row.profile_statistics_json, null);
  const trainingPeriod = parseJsonColumn(row.training_period_json, null);

  const latitude =
    row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null;
  const longitude =
    row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null;

  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    createdBy: row.creator_name
      ? {
          id: Number(row.user_id),
          name: row.creator_name,
          email: row.creator_email,
          role: row.creator_role,
          isActive: Boolean(row.creator_is_active)
        }
      : undefined,
    input: {
      date: String(row.target_date),
      hour: Number(row.target_hour),
      temperature: Number(row.temperature),
      max_temperature: Number(row.max_temperature),
      min_temperature: Number(row.min_temperature),
      wind_speed: Number(row.wind_speed),
      precipitation: Number(row.precipitation),
      humidity: Number(row.humidity),
      weather: Number(row.weather_code),
      sunshine: Number(row.sunshine),
      season: Number(row.season_code),
      is_holiday: Boolean(row.is_holiday),
      latitude,
      longitude,
      location_influences_model: Boolean(row.location_influences_model)
    },
    response: {
      input: {
        date: String(row.target_date),
        hour: Number(row.target_hour),
        day_of_week: Number(row.day_of_week),
        day_name: row.day_name,
        is_weekend: Boolean(row.is_weekend)
      },
      prediction: {
        predicted_hourly_bicycle_trips: Number(row.predicted_hourly_trips),
        demand_profile: row.demand_profile,
        profile_average_demand:
          row.profile_average_demand !== null && row.profile_average_demand !== undefined
            ? Number(row.profile_average_demand)
            : 0,
        profile_description: row.profile_description || '',
        ...(profileStats ? { profile_statistics: profileStats } : {})
      },
      baseline: {
        weekday_hour_baseline_demand: Number(row.weekday_hour_baseline),
        difference_from_baseline_pct: Number(row.difference_from_baseline_pct)
      },
      capacity: {
        recommendation: row.recommendation,
        estimated_concurrent_bicycles: Number(row.estimated_concurrent_bicycles),
        recommended_concurrent_capacity: Number(row.recommended_concurrent_capacity),
        mean_trip_duration_minutes:
          row.mean_trip_duration_minutes !== null && row.mean_trip_duration_minutes !== undefined
            ? Number(row.mean_trip_duration_minutes)
            : 0,
        safety_buffer_pct:
          row.safety_buffer_pct !== null && row.safety_buffer_pct !== undefined
            ? Number(row.safety_buffer_pct)
            : 20
      },
      station_allocation: {
        method: row.station_allocation_method || '',
        top_stations: stations.map((st) => ({
          station_id: Number(st.station_id),
          station_name: st.station_name,
          historical_share_pct: Number(st.historical_share_pct),
          expected_pickups: Number(st.expected_pickups)
        })),
        remaining_stations:
          row.remaining_station_share_pct !== null && row.remaining_station_pickups !== null
            ? {
                share_pct: Number(row.remaining_station_share_pct),
                expected_pickups: Number(row.remaining_station_pickups)
              }
            : null
      },
      ...(trainingPeriod ? { training_period: trainingPeriod } : {}),
      warnings: Array.isArray(warnings) ? warnings : [],
      created_at: formatIso(row.ml_created_at || row.created_at),
      prediction_record_id: null
    },
    title: row.title || '',
    notes: row.notes || '',
    createdAt: formatIso(row.created_at),
    updatedAt: formatIso(row.updated_at)
  };
}

async function fetchStationsMap(predictionIds) {
  const map = new Map();
  if (!Array.isArray(predictionIds) || predictionIds.length === 0) {
    return map;
  }

  const placeholders = predictionIds.map(() => '?').join(', ');
  const rows = await query(
    `SELECT prediction_id, rank_order, station_id, station_name, historical_share_pct, expected_pickups
     FROM prediction_station_allocations
     WHERE prediction_id IN (${placeholders})
     ORDER BY prediction_id ASC, rank_order ASC`,
    predictionIds
  );

  for (const st of rows) {
    const key = Number(st.prediction_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(st);
  }
  return map;
}

const SELECT_WITH_USER = `
  SELECT
    p.*,
    u.name AS creator_name,
    u.email AS creator_email,
    u.role AS creator_role,
    u.is_active AS creator_is_active
  FROM prediction_history p
  INNER JOIN users u ON u.id = p.user_id
`;

const PredictionHistory = {
  async create({ userId, input, coordinates = {}, response, title = '', notes = '' }) {
    const mlInput = response.input || {};
    const mlPred = response.prediction || {};
    const mlBase = response.baseline || {};
    const mlCap = response.capacity || {};
    const mlStations = response.station_allocation || {};
    const remaining = mlStations.remaining_stations || null;
    const topStations = Array.isArray(mlStations.top_stations) ? mlStations.top_stations : [];

    const insertedId = await withTransaction(async (conn) => {
      const [res] = await conn.query(
        `INSERT INTO prediction_history (
          user_id, title, notes,
          target_date, target_hour,
          temperature, max_temperature, min_temperature,
          wind_speed, precipitation, humidity,
          weather_code, sunshine, season_code, is_holiday,
          latitude, longitude, location_influences_model,
          predicted_hourly_trips, demand_profile, profile_average_demand, profile_description,
          weekday_hour_baseline, difference_from_baseline_pct,
          recommendation, estimated_concurrent_bicycles, recommended_concurrent_capacity,
          mean_trip_duration_minutes, safety_buffer_pct,
          day_of_week, day_name, is_weekend,
          station_allocation_method, remaining_station_share_pct, remaining_station_pickups,
          warnings_json, profile_statistics_json, training_period_json, ml_created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          Number(userId),
          title,
          notes,
          input.date,
          input.hour,
          input.temperature,
          input.max_temperature,
          input.min_temperature,
          input.wind_speed,
          input.precipitation,
          input.humidity,
          input.weather,
          input.sunshine,
          input.season,
          input.is_holiday ? 1 : 0,
          coordinates.latitude ?? null,
          coordinates.longitude ?? null,
          0,
          mlPred.predicted_hourly_bicycle_trips,
          mlPred.demand_profile,
          mlPred.profile_average_demand ?? null,
          mlPred.profile_description ?? null,
          mlBase.weekday_hour_baseline_demand,
          mlBase.difference_from_baseline_pct ?? 0,
          mlCap.recommendation,
          mlCap.estimated_concurrent_bicycles ?? 0,
          mlCap.recommended_concurrent_capacity ?? 0,
          mlCap.mean_trip_duration_minutes ?? null,
          mlCap.safety_buffer_pct ?? null,
          mlInput.day_of_week ?? 0,
          mlInput.day_name || '',
          mlInput.is_weekend ? 1 : 0,
          mlStations.method ?? null,
          remaining ? remaining.share_pct : null,
          remaining ? remaining.expected_pickups : null,
          JSON.stringify(Array.isArray(response.warnings) ? response.warnings : []),
          mlPred.profile_statistics ? JSON.stringify(mlPred.profile_statistics) : null,
          response.training_period ? JSON.stringify(response.training_period) : null,
          toMySqlDateTimeOrNull(response.created_at)
        ]
      );

      const predictionId = Number(res.insertId);
      if (topStations.length > 0) {
        const stationValues = topStations.map((s, idx) => [
          predictionId,
          idx + 1,
          Number(s.station_id),
          String(s.station_name),
          Number(s.historical_share_pct),
          Number(s.expected_pickups)
        ]);
        await conn.query(
          `INSERT INTO prediction_station_allocations
            (prediction_id, rank_order, station_id, station_name, historical_share_pct, expected_pickups)
           VALUES ?`,
          [stationValues]
        );
      }

      return predictionId;
    });

    return await this.findById(insertedId);
  },

  async findById(id) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) return null;

    const rows = await query(`${SELECT_WITH_USER} WHERE p.id = ? LIMIT 1`, [parsedId]);
    if (rows.length === 0) return null;

    const stationsMap = await fetchStationsMap([parsedId]);
    return serializePredictionRow(rows[0], stationsMap.get(parsedId) || []);
  },

  async list({
    page = 1,
    limit = 10,
    userId,
    date,
    startDate,
    endDate,
    demandProfile,
    recommendation,
    search
  } = {}) {
    const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
    const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 10));
    const offset = (safePage - 1) * safeLimit;

    const whereClauses = [];
    const params = [];

    if (userId !== undefined && userId !== null) {
      whereClauses.push('p.user_id = ?');
      params.push(Number(userId));
    }

    if (date) {
      whereClauses.push('p.target_date = ?');
      params.push(date);
    } else {
      if (startDate) {
        whereClauses.push('p.target_date >= ?');
        params.push(startDate);
      }
      if (endDate) {
        whereClauses.push('p.target_date <= ?');
        params.push(endDate);
      }
    }

    if (demandProfile) {
      whereClauses.push('p.demand_profile = ?');
      params.push(demandProfile);
    }

    if (recommendation) {
      whereClauses.push('p.recommendation = ?');
      params.push(recommendation);
    }

    if (search) {
      whereClauses.push("p.title LIKE ? ESCAPE '\\\\'");
      params.push(`%${escapeLike(search)}%`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [countRows, rows] = await Promise.all([
      query(`SELECT COUNT(*) AS total FROM prediction_history p ${whereSql}`, params),
      query(
        `${SELECT_WITH_USER}
         ${whereSql}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ? OFFSET ?`,
        [...params, safeLimit, offset]
      )
    ]);

    const ids = rows.map((r) => Number(r.id));
    const stationsMap = await fetchStationsMap(ids);

    const total = Number(countRows[0]?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / safeLimit));

    return {
      records: rows.map((row) => serializePredictionRow(row, stationsMap.get(Number(row.id)) || [])),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages,
        hasNextPage: safePage < totalPages,
        hasPrevPage: safePage > 1
      }
    };
  },

  async updateMetadata(id, { title, notes }) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) return null;

    const fields = [];
    const params = [];

    if (title !== undefined) {
      fields.push('title = ?');
      params.push(title);
    }
    if (notes !== undefined) {
      fields.push('notes = ?');
      params.push(notes);
    }

    if (fields.length > 0) {
      params.push(parsedId);
      await query(`UPDATE prediction_history SET ${fields.join(', ')} WHERE id = ?`, params);
    }

    return await this.findById(parsedId);
  },

  async deleteById(id) {
    const parsedId = Number.parseInt(id, 10);
    if (!Number.isInteger(parsedId) || parsedId <= 0) return false;

    const result = await query('DELETE FROM prediction_history WHERE id = ?', [parsedId]);
    return Number(result.affectedRows || 0) > 0;
  },

  async getSummaryMetrics() {
    const [aggRows, recentRows] = await Promise.all([
      query(`
        SELECT
          COUNT(*) AS totalPredictions,
          COALESCE(AVG(predicted_hourly_trips), 0) AS avgPredictedDemand,
          COALESCE(MAX(predicted_hourly_trips), 0) AS maxPredictedDemand,
          COALESCE(SUM(CASE WHEN recommendation = 'Increase bicycle availability' THEN 1 ELSE 0 END), 0) AS increaseCount
        FROM prediction_history
      `),
      query(`${SELECT_WITH_USER} ORDER BY p.created_at DESC, p.id DESC LIMIT 5`)
    ]);

    const agg = aggRows[0] || {};
    const ids = recentRows.map((r) => Number(r.id));
    const stationsMap = await fetchStationsMap(ids);

    return {
      summary: {
        totalPredictions: Number(agg.totalPredictions || 0),
        averagePredictedDemand: Number(Number(agg.avgPredictedDemand || 0).toFixed(2)),
        peakPredictedDemand: Number(Number(agg.maxPredictedDemand || 0).toFixed(2)),
        increaseRecommendations: Number(agg.increaseCount || 0)
      },
      recentPredictions: recentRows.map((row) =>
        serializePredictionRow(row, stationsMap.get(Number(row.id)) || [])
      )
    };
  },

  async countAll() {
    const rows = await query('SELECT COUNT(*) AS cnt FROM prediction_history');
    return Number(rows[0]?.cnt || 0);
  }
};

module.exports = {
  PredictionHistory
};
