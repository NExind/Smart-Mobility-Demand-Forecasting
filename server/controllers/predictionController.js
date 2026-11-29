const predictionService = require('../services/predictionService');
const { asyncHandler } = require('../utils/errors');

const create = asyncHandler(async (req, res) => {
  const record = await predictionService.createPrediction({
    userId: req.user._id,
    input: req.validatedPredictionPayload,
    title: req.validatedPredictionMeta.title,
    notes: req.validatedPredictionMeta.notes
  });

  res.status(201).json({
    success: true,
    data: { prediction: record }
  });
});

const list = asyncHandler(async (req, res) => {
  const result = await predictionService.listPredictions({
    requester: req.user,
    query: req.validatedListQuery
  });

  res.status(200).json({
    success: true,
    data: result.records,
    pagination: result.pagination
  });
});

const getById = asyncHandler(async (req, res) => {
  const record = await predictionService.getPredictionById({
    recordId: req.params.id,
    requester: req.user
  });

  res.status(200).json({
    success: true,
    data: { prediction: record }
  });
});

const updateMetadata = asyncHandler(async (req, res) => {
  const record = await predictionService.updatePredictionMetadata({
    recordId: req.params.id,
    requester: req.user,
    updates: req.validatedHistoryPatch
  });

  res.status(200).json({
    success: true,
    data: { prediction: record }
  });
});

const remove = asyncHandler(async (req, res) => {
  const result = await predictionService.deletePrediction({
    recordId: req.params.id,
    requester: req.user
  });

  res.status(200).json({
    success: true,
    data: result
  });
});

const dashboardSummary = asyncHandler(async (req, res) => {
  const summary = await predictionService.getDashboardSummary({
    requester: req.user
  });

  res.status(200).json({
    success: true,
    data: summary
  });
});

module.exports = {
  create,
  list,
  getById,
  updateMetadata,
  remove,
  dashboardSummary
};
