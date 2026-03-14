# API Documentation — Event Tracker

Base URL: `http://localhost:3000`

---

## GET /health

Returns the current health status of the API service.

**Response 200**
```json
{
  "status": "ok",
  "timestamp": "2023-10-27T10:00:00.000Z",
  "services": {
    "database": "connected",
    "api": "running"
  }
}
```

---

## POST /api/v1/activities

Ingests a user activity event. The event is validated and published asynchronously to the RabbitMQ `user_activities` queue.

### Request Headers

| Header        | Value            |
|---------------|-----------------|
| Content-Type  | application/json |

### Request Body

| Field      | Type   | Required | Description                        |
|------------|--------|----------|------------------------------------|
| userId     | string | Yes      | Unique identifier of the user      |
| eventType  | string | Yes      | Non-empty category label           |
| timestamp  | string | Yes      | ISO-8601 UTC date-time string      |
| payload    | object | Yes      | Arbitrary JSON metadata            |

**Example**
```json
{
  "userId": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
  "eventType": "user_login",
  "timestamp": "2023-10-27T10:00:00Z",
  "payload": {
    "ipAddress": "192.168.1.1",
    "device": "desktop",
    "browser": "Chrome"
  }
}
```

### Responses

#### 202 Accepted — Event queued successfully

```json
{
  "message": "Activity event accepted and queued for processing",
  "eventId": "550e8400-e29b-41d4-a716-446655440000"
}
```

#### 400 Bad Request — Validation failure

```json
{
  "error": "Bad Request",
  "message": "Input validation failed",
  "details": [
    { "field": "timestamp", "message": "timestamp must be a valid ISO-8601 date string" }
  ]
}
```

#### 429 Too Many Requests — Rate limit exceeded

**Headers:**
```
Retry-After: 47
```

```json
{
  "error": "Too Many Requests",
  "message": "Rate limit exceeded. Maximum 50 requests per 60 seconds.",
  "retryAfter": 47
}
```

#### 503 Service Unavailable — Broker not reachable

```json
{
  "error": "Service Unavailable",
  "message": "Unable to queue the activity event. Please try again later."
}
```

---

## Rate Limiting

- **Algorithm:** Sliding window
- **Limit:** 50 requests per 60-second window per unique client IP
- **Key:** `X-Forwarded-For` header (first value) or `socket.remoteAddress`
- **Exceeded response:** `429 Too Many Requests` with `Retry-After` header (seconds)

---

## curl Examples

```bash
# Submit a valid activity
curl -X POST http://localhost:3000/api/v1/activities \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "a1b2c3d4-e5f6-7890-1234-567890abcdef",
    "eventType": "page_view",
    "timestamp": "2023-10-27T12:00:00Z",
    "payload": { "page": "/dashboard" }
  }'

# Health check
curl http://localhost:3000/health

# Trigger 429 (run 51 times quickly)
for i in $(seq 1 51); do
  curl -s -o /dev/null -w "%{http_code}\n" \
    -X POST http://localhost:3000/api/v1/activities \
    -H "Content-Type: application/json" \
    -d '{"userId":"u1","eventType":"test","timestamp":"2023-01-01T00:00:00Z","payload":{}}'
done
```

---

## Error Code Reference

| Code | Meaning              |
|------|----------------------|
| 202  | Accepted & queued    |
| 400  | Validation error     |
| 404  | Route not found      |
| 429  | Rate limit exceeded  |
| 503  | Broker unavailable   |
