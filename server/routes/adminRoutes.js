const express = require('express');
const adminController = require('../controllers/adminController');
const {
  validateIntId,
  validateAdminUserCreate,
  validateAdminUserUpdate,
  validateAdminRoleUpdate,
  validateAdminStatusUpdate
} = require('../middleware/validate');

const router = express.Router();

router.get('/users', adminController.listUsers);
router.post('/users', validateAdminUserCreate, adminController.createUser);
router.patch('/users/:id', validateIntId('id'), validateAdminUserUpdate, adminController.updateUser);
router.patch('/users/:id/role', validateIntId('id'), validateAdminRoleUpdate, adminController.updateUserRole);
router.patch('/users/:id/status', validateIntId('id'), validateAdminStatusUpdate, adminController.updateUserStatus);

module.exports = router;
