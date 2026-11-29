const mongoose = require('mongoose');

const predictionInputSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, trim: true },
    hour: { type: Number, required: true, min: 0, max: 23 },
    temperature: { type: Number, required: true },
    max_temperature: { type: Number, required: true },
    min_temperature: { type: Number, required: true },
    wind_speed: { type: Number, required: true, min: 0 },
    precipitation: { type: Number, required: true, min: 0 },
    humidity: { type: Number, required: true, min: 0, max: 100 },
    weather: { type: Number, required: true },
    sunshine: { type: Number, required: true, min: 0 },
    season: { type: Number, required: true },
    is_holiday: { type: Boolean, required: true }
  },
  { _id: false }
);

const predictionHistorySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'userId is required']
    },
    input: {
      type: predictionInputSchema,
      required: [true, 'Original prediction input is required']
    },
    response: {
      type: mongoose.Schema.Types.Mixed,
      required: [true, 'ML prediction response is required']
    },
    title: {
      type: String,
      trim: true,
      maxlength: [150, 'Title cannot exceed 150 characters'],
      default: ''
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [2000, 'Notes cannot exceed 2000 characters'],
      default: ''
    }
  },
  {
    collection: 'prediction_history',
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        ret.id = String(ret._id);
        return ret;
      }
    }
  }
);

predictionHistorySchema.index({ userId: 1 });
predictionHistorySchema.index({ createdAt: -1 });
predictionHistorySchema.index({ userId: 1, createdAt: -1 });
predictionHistorySchema.index({ userId: 1, 'input.date': 1, createdAt: -1 });
predictionHistorySchema.index({ 'response.prediction.demand_profile': 1 });
predictionHistorySchema.index({ 'response.capacity.recommendation': 1 });

const PredictionHistory = mongoose.model('PredictionHistory', predictionHistorySchema);

module.exports = {
  PredictionHistory
};
