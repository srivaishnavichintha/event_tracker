const amqp = require('amqplib');

const QUEUE_NAME = 'user_activities';
let connection = null;
let channel = null;

async function connectRabbitMQ() {
  const url = process.env.RABBITMQ_URL || 'amqp://guest:guest@localhost:5672';
  connection = await amqp.connect(url);
  channel = await connection.createChannel();

  await channel.assertQueue(QUEUE_NAME, { durable: true });

  connection.on('error', (err) => {
    console.error('RabbitMQ connection error:', err.message);
    connection = null;
    channel = null;
  });

  connection.on('close', () => {
    console.warn('RabbitMQ connection closed');
    connection = null;
    channel = null;
  });

  return channel;
}

async function publishMessage(message) {
  if (!channel) {
    throw new Error('RabbitMQ channel not available');
  }

  const content = Buffer.from(JSON.stringify(message));
  const sent = channel.sendToQueue(QUEUE_NAME, content, {
    persistent: true,
    contentType: 'application/json',
  });

  if (!sent) {
    throw new Error('Failed to publish message to RabbitMQ');
  }

  return true;
}

async function closeRabbitMQ() {
  try {
    if (channel) await channel.close();
    if (connection) await connection.close();
  } catch (err) {
    console.error('Error closing RabbitMQ:', err.message);
  }
}

function getChannel() {
  return channel;
}

module.exports = { connectRabbitMQ, publishMessage, closeRabbitMQ, getChannel, QUEUE_NAME };
