const express = require('express');
const authController = require('../controllers/authController');
const { authenticate } = require('../middleware/authMiddleware');
const { buildLoginLimiters } = require('../middleware/rateLimit');

const router = express.Router();
const loginLimiters = buildLoginLimiters();

router.post('/login', loginLimiters.perIp, loginLimiters.perAccount, authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', authController.logout);
router.post('/change-password', authenticate, authController.changePassword);
router.get('/me', authenticate, authController.me);

module.exports = router;
