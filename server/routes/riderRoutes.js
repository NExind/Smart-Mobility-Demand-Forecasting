const express = require('express');
const riderController = require('../controllers/riderController');
const { ROLES } = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { validateRiderEstimateInput } = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);
router.use(authorize(ROLES.RIDER, ROLES.OPERATOR, ROLES.ADMIN));

router.get('/insights', riderController.insights);
router.post('/estimate', validateRiderEstimateInput, riderController.estimate);

module.exports = router;
