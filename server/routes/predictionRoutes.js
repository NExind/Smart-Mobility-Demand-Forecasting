const express = require('express');
const predictionController = require('../controllers/predictionController');
const { ROLES } = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const {
  validateObjectId,
  validatePredictionInput,
  validateHistoryPatchInput,
  validatePredictionListQuery
} = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);
router.use(authorize(ROLES.OPERATOR, ROLES.ADMIN));

router.get('/dashboard-summary', predictionController.dashboardSummary);
router.post('/', validatePredictionInput, predictionController.create);
router.get('/', validatePredictionListQuery, predictionController.list);
router.get('/:id', validateObjectId('id'), predictionController.getById);
router.patch('/:id', validateObjectId('id'), validateHistoryPatchInput, predictionController.updateMetadata);
router.delete('/:id', validateObjectId('id'), predictionController.remove);

module.exports = router;
