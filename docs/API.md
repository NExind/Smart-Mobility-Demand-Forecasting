# REST API Reference — Node.js Admin Backend

All browser traffic communicates exclusively with the Node.js/Express Admin backend (`/api/*`). The frontend never connects directly to MySQL or the Python FastAPI service, and internal `POST ${ML_SERVICE_URL}/predict` calls are authenticated using `X-ML-Service-Token` (`ML_SERVICE_TOKEN`, never exposed to browser clients).

> **Deployment Security Notice:** This Admin application intentionally opens directly into the Admin Workspace without a login page. Do not expose it on an unrestricted public URL without perimeter protection (VPN, Zero-Trust Access, IP allowlisting, or an authenticating reverse proxy). In `NODE_ENV=production`, startup fails closed unless `ALLOW_UNAUTHENTICATED_ADMIN=true` is explicitly configured.

## Conventions

- **Success Envelope:** `{ "success": true, "data": ... }` (plus `"pagination": { ... }` on paginated lists).
- **Error Envelope:** `{ "success": false, "error": { "code": "...", "message": "...", "details": [...] } }`.
- **Same-Origin Protection:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) with browser `Origin`/`Referer` headers must match `CORS_ORIGIN` or the request host.

---

## 1. Health Endpoint

### `GET /api/health`
Diagnostic check verifying MySQL connectivity (`SELECT 1`) and internal Python ML service readiness (`${ML_SERVICE_URL}/health`). Never exposes database credentials or secrets.

---

## 2. Prediction & History CRUD (`/api/predictions`)

### `POST /api/predictions`
Validates the 12 ML input fields plus optional paired `latitude`/`longitude` coordinates and optional `title`/`notes`/`userId`, forwards **only** the 12 model features to Python `POST ${ML_SERVICE_URL}/predict`, persists normalized records in MySQL (`prediction_history` + `prediction_station_allocations`), and returns `201`.
- **Required 12 ML fields:** `date` (`YYYY-MM-DD`), `hour` (`0..23`), `temperature`, `max_temperature`, `min_temperature` (`min <= temperature <= max`), `wind_speed` (`>= 0`), `precipitation` (`>= 0`), `humidity` (`0..100`), `weather` (int), `sunshine` (`>= 0`), `season` (int `0..3`), `is_holiday` (`boolean`).
- **Optional location context fields:** `latitude` (`-90..90`), `longitude` (`-180..180`). Must be supplied as a pair or both omitted. Persisted with `location_influences_model: false` because the city-wide Bergen ML model does not ingest coordinates.
- **Optional metadata fields:** `title` (<= 150 chars), `notes` (<= 2000 chars), `userId` (positive integer referencing an active user; defaults to the primary active Admin).
- **Error mapping:** `400` validation error or inactive user, `404` unknown `userId`, `422` Python holiday mismatch / validation, `502` malformed ML output, `503` ML service unreachable or model unloaded, `504` ML timeout.

### `GET /api/predictions`
Returns paginated system-wide history sorted newest-first (`created_at DESC, id DESC`) joined with creator details (`createdBy`).
- **Query Params:** `page` (default 1), `limit` (1-100, default 10), `date` (`YYYY-MM-DD`), `startDate`, `endDate`, `demandProfile`, `recommendation`, `search` (case-insensitive substring match on `title`), `userId` (positive integer filter).

### `GET /api/predictions/dashboard-summary`
Returns aggregate summary metrics (`totalPredictions`, `averagePredictedDemand`, `peakPredictedDemand`, `increaseRecommendations`), `usersSummary` (`totalUsers`, `activeUsers`, `inactiveUsers`), and latest 5 predictions.

### `GET /api/predictions/:id`
Validates positive integer ID (`400` invalid ID, `404` missing record). Returns full serialized record including `input` (with `latitude`, `longitude`, `location_influences_model`) and normalized station allocations.

### `PATCH /api/predictions/:id`
Updates **only** `title` and/or `notes`. Rejects requests attempting to modify `input`, `response`, `userId`, or coordinates (`400`).

### `DELETE /api/predictions/:id`
Deletes only the specified prediction record (`ON DELETE CASCADE` removes child `prediction_station_allocations`). Never deletes user records.

---

## 3. Admin User Management (`/api/admin/users`)

### `GET /api/admin/users`
Paginated user list (`page`, `limit`, `role`, `isActive`, `search`).

### `POST /api/admin/users`
Creates a user account without requiring a password (`{ "name": string (2-100), "email": string, "role": "Admin" | "Operator" | "Rider", "isActive": boolean }`). Returns `201`, or `409` on duplicate email.

### `PATCH /api/admin/users/:id`
Updates `name`, `email`, and/or `role`. Protects the last active Administrator from demotion (`400`).

### `PATCH /api/admin/users/:id/role`
Body: `{ "role": "Admin" | "Operator" | "Rider" }`. Protects the last active Administrator (`400`).

### `PATCH /api/admin/users/:id/status`
Body: `{ "isActive": boolean }`. Deactivating sets `is_active = 0` without deleting any prediction history. Protects the last active Administrator from deactivation (`400`).
