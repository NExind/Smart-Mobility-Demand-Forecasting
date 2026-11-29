const predictionService = require('../services/predictionService');
const { asyncHandler } = require('../utils/errors');

const insights = asyncHandler(async (_req, res) => {
  const data = await predictionService.getRiderInsights();
  res.status(200).json({
    success: true,
    data
  });
});

const estimate = asyncHandler(async (req, res) => {
  const estimateResult = await predictionService.estimateRiderDemand(
    req.validatedPredictionPayload
  );
  res.status(200).json({
    success: true,
    data: { forecast: estimateResult }
  });
});

module.exports = {
  insights,
  estimate
};
