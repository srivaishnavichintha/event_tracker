const express = require('express');
const mongoose = require('mongoose');
const { connectRabbitMQ, closeRabbitMQ } = require('./services/rabbitmq');
const activityRoutes = require('./routes/activityRoutes');

const app = express();
const PORT = process.env.API_PORT || 3000;

app.use(express.json());

// Health check endpoint
app.get('/health', async (req, res) => {
  const dbState = mongoose.connection.readyState;
  const dbStatus = ['disconnected', 'connected', 'connecting', 'disconnecting'][dbState] || 'unknown';
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    services: {
      database: dbStatus,
      api: 'running',
    },
  });
});

// Activity routes
app.use('/api/v1', activityRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

let server;

async function start() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.DATABASE_URL);
    console.log('Connected to MongoDB');

    // Connect to RabbitMQ
    await connectRabbitMQ();
    console.log('Connected to RabbitMQ');

    server = app.listen(PORT, () => {
      console.log(`API service running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start API service:', err);
    process.exit(1);
  }
}

async function shutdown() {
  console.log('Shutting down gracefully...');
  if (server) server.close();
  await mongoose.disconnect();
  await closeRabbitMQ();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

if (require.main === module) {
  start();
}

module.exports = app;
