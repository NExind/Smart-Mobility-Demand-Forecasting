const express = require('express');
const predictionController = require('../controllers/predictionController');
const {
  validateIntId,
  validatePredictionInput,
  validateHistoryPatchInput,
  validatePredictionListQuery
} = require('../middleware/validate');

const router = express.Router();

router.get('/dashboard-summary', predictionController.dashboardSummary);
router.post('/', validatePredictionInput, predictionController.create);
router.get('/', validatePredictionListQuery, predictionController.list);
router.get('/:id', validateIntId('id'), predictionController.getById);
router.patch('/:id', validateIntId('id'), validateHistoryPatchInput, predictionController.updateMetadata);
router.delete('/:id', validateIntId('id'), predictionController.remove);

module.exports = router;
