const amqp = require('amqplib');
const mongoose = require('mongoose');
const { processMessage } = require('./services/activityProcessor');

const QUEUE_NAME = 'user_activities';
const RECONNECT_DELAY_MS = 5000;

let connection = null;
let channel = null;

async function connectDB() {
  await mongoose.connect(process.env.DATABASE_URL);
  console.log('Consumer: Connected to MongoDB');
}

async function connectRabbitMQ() {
  const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
  connection = await amqp.connect(url);
  channel = await connection.createChannel();

  // Process one message at a time
  channel.prefetch(1);

  await channel.assertQueue(QUEUE_NAME, { durable: true });
  console.log(`Consumer: Listening on queue "${QUEUE_NAME}"`);

  channel.consume(QUEUE_NAME, async (msg) => {
    if (!msg) return; // null means queue cancelled

    try {
      const { event } = await processMessage(msg.content);
      console.log(`Consumer: Processed event ${event.id} (${event.eventType})`);
      channel.ack(msg);
    } catch (err) {
      console.error('Consumer: Failed to process message:', err.message);
      // Nack without requeue to avoid infinite poison-message loop
      channel.nack(msg, false, false);
    }
  });

  connection.on('error', (err) => {
    console.error('Consumer: RabbitMQ connection error:', err.message);
    scheduleReconnect();
  });

  connection.on('close', () => {
    console.warn('Consumer: RabbitMQ connection closed, reconnecting...');
    scheduleReconnect();
  });
}

function scheduleReconnect() {
  connection = null;
  channel = null;
  setTimeout(start, RECONNECT_DELAY_MS);
}

async function start() {
  try {
    if (mongoose.connection.readyState === 0) {
      await connectDB();
    }
    await connectRabbitMQ();
  } catch (err) {
    console.error('Consumer: Startup error:', err.message);
    scheduleReconnect();
  }
}

async function shutdown() {
  console.log('Consumer: Shutting down...');
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();
    await mongoose.disconnect();
  } catch (e) {
    console.error(e.message);
  }
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

if (require.main === module) {
  start();
}

module.exports = { start };
