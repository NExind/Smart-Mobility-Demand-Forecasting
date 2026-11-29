const { PredictionHistory } = require('../models/PredictionHistory');
const { ROLES } = require('../models/User');
const { ForbiddenError, NotFoundError } = require('../utils/errors');
const mlService = require('./mlService');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializePredictionRecord(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : doc;
  const userObj = obj.userId && typeof obj.userId === 'object' && obj.userId._id ? obj.userId : null;

  return {
    id: String(obj._id),
    _id: obj._id,
    userId: userObj ? String(userObj._id) : String(obj.userId),
    createdBy: userObj
      ? {
          id: String(userObj._id),
          name: userObj.name,
          email: userObj.email,
          role: userObj.role
        }
      : undefined,
    input: obj.input,
    response: obj.response,
    title: obj.title || '',
    notes: obj.notes || '',
    createdAt: obj.createdAt,
    updatedAt: obj.updatedAt
  };
}

function classifyDemandBand(predictedTrips) {
  if (predictedTrips >= 75) return 'Peak';
  if (predictedTrips >= 45) return 'High';
  if (predictedTrips >= 20) return 'Moderate';
  return 'Low';
}

function projectRiderEstimate(mlResponse) {
  const predicted = Number(mlResponse.prediction?.predicted_hourly_bicycle_trips ?? 0);
  const topStations = Array.isArray(mlResponse.station_allocation?.top_stations)
    ? mlResponse.station_allocation.top_stations.slice(0, 8).map((s) => ({
        station_id: s.station_id,
        station_name: s.station_name,
        expected_pickups: s.expected_pickups,
        historical_share_pct: s.historical_share_pct
      }))
    : [];

  return {
    input: {
      date: mlResponse.input?.date,
      hour: mlResponse.input?.hour,
      day_name: mlResponse.input?.day_name,
      is_weekend: Boolean(mlResponse.input?.is_weekend)
    },
    demand: {
      predicted_hourly_bicycle_trips: predicted,
      demand_level: classifyDemandBand(predicted),
      demand_profile: mlResponse.prediction?.demand_profile || 'Unknown'
    },
    station_estimates: topStations,
    warnings: Array.isArray(mlResponse.warnings) ? mlResponse.warnings : [],
    generated_at: mlResponse.created_at
  };
}

async function createPrediction({ userId, input, title = '', notes = '' }) {
  const mlResponse = await mlService.predictDemand(input);

  const record = await PredictionHistory.create({
    userId,
    input,
    response: mlResponse,
    title,
    notes
  });

  return serializePredictionRecord(record);
}

async function listPredictions({ requester, query }) {
  const filter = {
    userId: { $exists: true, $ne: null }
  };

  if (requester.role !== ROLES.ADMIN) {
    filter.userId = requester._id;
  } else if (query.userId) {
    filter.userId = query.userId;
  }

  if (query.date) {
    filter['input.date'] = query.date;
  } else if (query.startDate || query.endDate) {
    filter['input.date'] = {};
    if (query.startDate) filter['input.date'].$gte = query.startDate;
    if (query.endDate) filter['input.date'].$lte = query.endDate;
  }

  if (query.demandProfile) {
    filter['response.prediction.demand_profile'] = query.demandProfile;
  }

  if (query.recommendation) {
    filter['response.capacity.recommendation'] = query.recommendation;
  }

  if (query.search) {
    filter.title = new RegExp(escapeRegex(query.search), 'i');
  }

  const skip = (query.page - 1) * query.limit;

  const [records, total] = await Promise.all([
    PredictionHistory.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(query.limit)
      .populate('userId', 'name email role'),
    PredictionHistory.countDocuments(filter)
  ]);

  const totalPages = Math.max(1, Math.ceil(total / query.limit));

  return {
    records: records.map(serializePredictionRecord),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNextPage: query.page < totalPages,
      hasPrevPage: query.page > 1
    }
  };
}

async function findOwnedOrAdminRecord(recordId, requester) {
  const record = await PredictionHistory.findById(recordId).populate('userId', 'name email role');
  if (!record || !record.userId) {
    throw new NotFoundError('Prediction record not found');
  }

  const ownerId = String(record.userId._id || record.userId);
  if (requester.role !== ROLES.ADMIN && ownerId !== String(requester._id)) {
    throw new ForbiddenError('You do not have permission to access this prediction record');
  }

  return record;
}

async function getPredictionById({ recordId, requester }) {
  const record = await findOwnedOrAdminRecord(recordId, requester);
  return serializePredictionRecord(record);
}

async function updatePredictionMetadata({ recordId, requester, updates }) {
  const record = await findOwnedOrAdminRecord(recordId, requester);

  if (updates.title !== undefined) {
    record.title = updates.title;
  }
  if (updates.notes !== undefined) {
    record.notes = updates.notes;
  }

  await record.save();
  return serializePredictionRecord(record);
}

async function deletePrediction({ recordId, requester }) {
  const record = await findOwnedOrAdminRecord(recordId, requester);
  await PredictionHistory.deleteOne({ _id: record._id });
  return { deletedId: String(record._id) };
}

async function getDashboardSummary({ requester }) {
  const scopeFilter = {
    userId: { $exists: true, $ne: null }
  };
  if (requester.role !== ROLES.ADMIN) {
    scopeFilter.userId = requester._id;
  }

  const [totalCount, recentDocs, aggregateResult] = await Promise.all([
    PredictionHistory.countDocuments(scopeFilter),
    PredictionHistory.find(scopeFilter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(5)
      .populate('userId', 'name email role'),
    PredictionHistory.aggregate([
      { $match: scopeFilter },
      {
        $group: {
          _id: null,
          avgPredictedDemand: { $avg: '$response.prediction.predicted_hourly_bicycle_trips' },
          maxPredictedDemand: { $max: '$response.prediction.predicted_hourly_bicycle_trips' },
          increaseCount: {
            $sum: {
              $cond: [
                { $eq: ['$response.capacity.recommendation', 'Increase bicycle availability'] },
                1,
                0
              ]
            }
          }
        }
      }
    ])
  ]);

  const metrics = aggregateResult[0] || {
    avgPredictedDemand: 0,
    maxPredictedDemand: 0,
    increaseCount: 0
  };

  return {
    scope: requester.role === ROLES.ADMIN ? 'system' : 'personal',
    summary: {
      totalPredictions: totalCount,
      averagePredictedDemand: Number((metrics.avgPredictedDemand || 0).toFixed(2)),
      peakPredictedDemand: Number((metrics.maxPredictedDemand || 0).toFixed(2)),
      increaseRecommendations: metrics.increaseCount || 0
    },
    recentPredictions: recentDocs.map(serializePredictionRecord)
  };
}

async function getRiderInsights() {
  const docs = await PredictionHistory.find({
    userId: { $exists: true, $ne: null },
    'response.prediction.predicted_hourly_bicycle_trips': { $exists: true }
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(6)
    .select('input response createdAt')
    .lean();

  const insights = docs.map((doc) => projectRiderEstimate(doc.response || {}));

  const latest = insights[0] || null;
  const averageTrips =
    insights.length > 0
      ? Number(
          (
            insights.reduce((sum, item) => sum + item.demand.predicted_hourly_bicycle_trips, 0) /
            insights.length
          ).toFixed(2)
        )
      : 0;

  return {
    hasData: insights.length > 0,
    summary: {
      recentForecastCount: insights.length,
      averageExpectedTrips: averageTrips,
      latestDemandLevel: latest ? latest.demand.demand_level : null
    },
    latestForecast: latest,
    recentForecasts: insights
  };
}

async function estimateRiderDemand(input) {
  const mlResponse = await mlService.predictDemand(input);
  return projectRiderEstimate(mlResponse);
}

module.exports = {
  createPrediction,
  listPredictions,
  getPredictionById,
  updatePredictionMetadata,
  deletePrediction,
  getDashboardSummary,
  getRiderInsights,
  estimateRiderDemand
};
