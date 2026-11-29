const express = require('express');
const adminController = require('../controllers/adminController');
const { ROLES } = require('../models/User');
const { authenticate } = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const {
  validateObjectId,
  validateAdminRoleUpdate,
  validateAdminStatusUpdate
} = require('../middleware/validate');

const router = express.Router();

router.use(authenticate);
router.use(authorize(ROLES.ADMIN));

router.get('/users', adminController.listUsers);
router.patch('/users/:id/role', validateObjectId('id'), validateAdminRoleUpdate, adminController.updateUserRole);
router.patch('/users/:id/status', validateObjectId('id'), validateAdminStatusUpdate, adminController.updateUserStatus);

module.exports = router;
