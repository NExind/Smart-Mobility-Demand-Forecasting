const { PredictionHistory } = require('../models/PredictionHistory');
const { User } = require('../models/User');
const { BadRequestError, NotFoundError } = require('../utils/errors');
const mlService = require('./mlService');

async function resolvePredictionUserId(requestedUserId) {
  if (requestedUserId !== undefined && requestedUserId !== null) {
    const user = await User.findById(requestedUserId);
    if (!user) {
      throw new NotFoundError('Selected user account was not found');
    }
    if (!user.isActive) {
      throw new BadRequestError('Cannot assign a new prediction to a deactivated user');
    }
    return user.id;
  }

  const primaryAdmin = await User.findPrimaryActiveAdmin();
  if (!primaryAdmin) {
    throw new BadRequestError(
      'No active Admin account exists in MySQL. Run `npm run seed` or activate an Admin user first.'
    );
  }
  return primaryAdmin.id;
}

async function createPrediction({ userId, input, coordinates, title = '', notes = '' }) {
  const ownerId = await resolvePredictionUserId(userId);
  const mlResponse = await mlService.predictDemand(input);

  return PredictionHistory.create({
    userId: ownerId,
    input,
    coordinates,
    response: mlResponse,
    title,
    notes
  });
}

async function listPredictions({ query }) {
  return PredictionHistory.list({
    page: query.page,
    limit: query.limit,
    userId: query.userId,
    date: query.date,
    startDate: query.startDate,
    endDate: query.endDate,
    demandProfile: query.demandProfile,
    recommendation: query.recommendation,
    search: query.search
  });
}

async function getPredictionById({ recordId }) {
  const record = await PredictionHistory.findById(recordId);
  if (!record) {
    throw new NotFoundError('Prediction record not found');
  }
  return record;
}

async function updatePredictionMetadata({ recordId, updates }) {
  const existing = await PredictionHistory.findById(recordId);
  if (!existing) {
    throw new NotFoundError('Prediction record not found');
  }

  return PredictionHistory.updateMetadata(recordId, updates);
}

async function deletePrediction({ recordId }) {
  const deleted = await PredictionHistory.deleteById(recordId);
  if (!deleted) {
    throw new NotFoundError('Prediction record not found');
  }
  return { deletedId: Number(recordId) };
}

async function getDashboardSummary() {
  const [{ summary, recentPredictions }, usersSummary] = await Promise.all([
    PredictionHistory.getSummaryMetrics(),
    User.getSummaryCounts()
  ]);

  return {
    scope: 'system',
    summary,
    usersSummary,
    recentPredictions
  };
}

module.exports = {
  createPrediction,
  listPredictions,
  getPredictionById,
  updatePredictionMetadata,
  deletePrediction,
  getDashboardSummary
};
