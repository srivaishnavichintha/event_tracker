const { v4: uuidv4 } = require('uuid');
const validator = require('validator');
const { publishMessage } = require('../services/rabbitmq');

/**
 * Validate ISO-8601 timestamp string.
 */
function isValidISO8601(str) {
  if (typeof str !== 'string') return false;
  return validator.isISO8601(str, { strict: true });
}

/**
 * POST /api/v1/activities
 * Validates input, publishes event to RabbitMQ, returns 202.
 */
async function createActivity(req, res) {
  const { userId, eventType, timestamp, payload } = req.body;
  const errors = [];

  // Validate userId
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    errors.push({ field: 'userId', message: 'userId is required and must be a non-empty string' });
  }

  // Validate eventType
  if (!eventType || typeof eventType !== 'string' || eventType.trim() === '') {
    errors.push({ field: 'eventType', message: 'eventType is required and must be a non-empty string' });
  }

  // Validate timestamp
  if (!timestamp) {
    errors.push({ field: 'timestamp', message: 'timestamp is required' });
  } else if (!isValidISO8601(timestamp)) {
    errors.push({ field: 'timestamp', message: 'timestamp must be a valid ISO-8601 date string' });
  }

  // Validate payload
  if (payload === undefined || payload === null) {
    errors.push({ field: 'payload', message: 'payload is required' });
  } else if (typeof payload !== 'object' || Array.isArray(payload)) {
    errors.push({ field: 'payload', message: 'payload must be a JSON object' });
  }

  if (errors.length > 0) {
    return res.status(400).json({
      error: 'Bad Request',
      message: 'Input validation failed',
      details: errors,
    });
  }

  const event = {
    id: uuidv4(),
    userId: userId.trim(),
    eventType: eventType.trim(),
    timestamp,
    payload,
    receivedAt: new Date().toISOString(),
  };

  try {
    await publishMessage(event);
    return res.status(202).json({
      message: 'Activity event accepted and queued for processing',
      eventId: event.id,
    });
  } catch (err) {
    console.error('Failed to publish event to RabbitMQ:', err.message);
    return res.status(503).json({
      error: 'Service Unavailable',
      message: 'Unable to queue the activity event. Please try again later.',
    });
  }
}

module.exports = { createActivity };
