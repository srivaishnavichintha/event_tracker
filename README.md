# Event-Driven User Activity Service

An event-driven microservice for tracking user activities using **Node.js**, **Express**, **RabbitMQ**, and **MongoDB**, fully containerised with Docker Compose.

```
┌─────────────┐   POST /activities   ┌───────────────┐   publish   ┌───────────┐
│   Client    │ ──────────────────▶  │   API Service  │ ──────────▶ │ RabbitMQ  │
└─────────────┘                      │  (rate limit)  │             │  queue    │
                                     └───────────────┘             └─────┬─────┘
                                                                          │ consume
                                                                    ┌─────▼──────┐
                                                                    │  Consumer  │
                                                                    │  Service   │
                                                                    └─────┬──────┘
                                                                          │ persist
                                                                    ┌─────▼──────┐
                                                                    │  MongoDB   │
                                                                    └────────────┘
```

---

## Quick Start

```bash
# 1. Clone
git clone <your-repo-url>
cd event-tracker

# 2. Configure (optional – defaults work out of the box)
cp .env.example .env

# 3. Run everything
docker compose up --build
```

Services will be available at:
| Service           | URL                          |
|-------------------|------------------------------|
| API               | http://localhost:3000        |
| RabbitMQ UI       | http://localhost:15672       |
| MongoDB           | mongodb://localhost:27017    |

RabbitMQ default credentials: `guest` / `guest`

---

## Running Tests

Tests run inside Docker (no local Node.js required):

```bash
# API unit + integration tests
docker compose exec api npm test

# Consumer unit tests
docker compose exec consumer npm test

# With coverage
docker compose exec api npm run test:coverage
docker compose exec consumer npm run test:coverage
```

To run tests locally (requires Node 18+ and `npm install` in each service):

```bash
cd api && npm install && npm test
cd consumer && npm install && npm test
```

---

## API Endpoints

See [API_DOCS.md](./API_DOCS.md) for full request/response documentation.

### POST /api/v1/activities

Ingest a user activity event.

```bash
curl -X POST http://localhost:3000/api/v1/activities \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
    "eventType": "user_login",
    "timestamp": "2023-10-27T10:00:00Z",
    "payload": { "device": "desktop", "browser": "Chrome" }
  }'
```

**Response 202:**
```json
{
  "message": "Activity event accepted and queued for processing",
  "eventId": "550e8400-e29b-41d4-a716-446655440000"
}
```

### GET /health

```bash
curl http://localhost:3000/health
```

---

## Architecture Decisions

### Event-Driven Decoupling
The API publishes events to a **durable** RabbitMQ queue (`user_activities`) and immediately returns `202 Accepted`. This ensures the API remains fast and available even when the consumer is temporarily down — no messages are lost.

### Rate Limiting — Sliding Window
A **sliding window** algorithm (in-memory `Map`, keyed by IP) was chosen over a fixed window because it prevents burst exploitation at window boundaries. The `Retry-After` header tells clients exactly how long to wait, enabling well-behaved backoff.

### Consumer Acknowledgement
The consumer uses `channel.prefetch(1)` to process one message at a time. It **ACKs** on success and **NACKs without requeue** on parse failure (poison messages) or unrecoverable errors, preventing infinite retry loops. Database duplicate-key errors are handled idempotently — already-stored events are silently skipped.

### Idempotency
Each event is assigned a UUID (`id`) by the API before publishing. The MongoDB schema enforces `unique: true` on this field. Duplicate deliveries from RabbitMQ are therefore silently ignored by the consumer.

### MongoDB Schema
`payload` is stored as `Mixed` type to support any JSON structure across different event types without schema migration.

### Containerisation
`docker-compose.yml` wires all four services (API, consumer, RabbitMQ, MongoDB) with proper `healthcheck` + `depends_on` conditions, so services start only after their dependencies are truly ready.

---

## Project Structure

```
event-tracker/
├── api/
│   ├── src/
│   │   ├── controllers/activityController.js
│   │   ├── middlewares/rateLimiter.js
│   │   ├── routes/activityRoutes.js
│   │   ├── services/rabbitmq.js
│   │   └── server.js
│   ├── tests/activity.test.js
│   ├── Dockerfile
│   └── package.json
├── consumer/
│   ├── src/
│   │   ├── models/activity.js
│   │   ├── services/activityProcessor.js
│   │   └── worker.js
│   ├── tests/activityProcessor.test.js
│   ├── Dockerfile
│   └── package.json
├── docker-compose.yml
├── .env.example
├── README.md
└── API_DOCS.md
```
