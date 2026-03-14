const Activity = require('../models/activity');

/**
 * Parses and validates a raw RabbitMQ message buffer.
 * Returns the parsed event object or throws on error.
 */
function parseMessage(msgContent) {
  if (!msgContent) throw new Error('Empty message content');

  let event;
  try {
    event = JSON.parse(msgContent.toString());
  } catch {
    throw new Error('Message is not valid JSON');
  }

  const requiredFields = ['id', 'userId', 'eventType', 'timestamp'];
  for (const field of requiredFields) {
    if (!event[field]) {
      throw new Error(`Missing required field: ${field}`);
    }
  }

  return event;
}

/**
 * Persists a parsed event to MongoDB.
 * Handles duplicate id gracefully (idempotent).
 */
async function saveActivity(event) {
  const doc = new Activity({
    id: event.id,
    userId: event.userId,
    eventType: event.eventType,
    timestamp: new Date(event.timestamp),
    processedAt: new Date(),
    payload: event.payload || {},
  });

  try {
    await doc.save();
    return doc;
  } catch (err) {
    // Duplicate key – already processed, treat as success (idempotency)
    if (err.code === 11000) {
      console.warn(`Duplicate event ignored: ${event.id}`);
      return null;
    }
    throw err;
  }
}

/**
 * Full processing pipeline: parse → validate → persist.
 */
async function processMessage(msgContent) {
  const event = parseMessage(msgContent);
  const saved = await saveActivity(event);
  return { event, saved };
}

module.exports = { parseMessage, saveActivity, processMessage };
