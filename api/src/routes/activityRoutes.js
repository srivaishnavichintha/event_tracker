const express = require('express');
const router = express.Router();
const { rateLimiter } = require('../middlewares/rateLimiter');
const { createActivity } = require('../controllers/activityController');

router.post('/activities', rateLimiter, createActivity);

module.exports = router;
