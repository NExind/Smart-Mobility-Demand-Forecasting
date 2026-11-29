# REST API Reference — Node.js Application Backend

All browser and client traffic communicates exclusively with the Node.js/Express application server (`/api/*`). The frontend never calls MongoDB or the Python FastAPI service directly, and internal `POST ${ML_SERVICE_URL}/predict` calls are authenticated using `X-ML-Service-Token` (`ML_SERVICE_TOKEN`, never exposed to browser clients).

## Conventions

- **Authentication:** HTTP-only signed JWT cookie (`sm_auth_token` by default; `SameSite=Lax`). Non-browser clients may also pass `Authorization: Bearer <token>`.
- **Success Envelope:** `{ "success": true, "data": ... }` (plus `"pagination": { ... }` on paginated lists).
- **Error Envelope:** `{ "success": false, "error": { "code": "...", "message": "...", "details": [...] } }`.
- **Same-Origin Protection:** State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) with browser `Origin`/`Referer` headers must match `CORS_ORIGIN` or the request host.

---

## 1. Health Endpoint

### `GET /api/health`
Public diagnostic check verifying MongoDB connectivity and internal Python ML service readiness (`${ML_SERVICE_URL}/health`). Never exposes database credentials or secrets.

---

## 2. Authentication & Profile Endpoints

### `POST /api/auth/register`
Public self-registration. Always assigns role `Rider` and blocks privileged role self-assignment (`Admin` / `Operator` rejected with `403`).
- **Body:** `{ "name": string (2-100), "email": string, "password": string (8-128) }`
- **Responses:** `201` (sets HTTP-only cookie, returns safe user without `passwordHash`), `400` validation error, `403` privileged role attempt, `409` duplicate email.

### `POST /api/auth/login`
Rate-limited credential authentication (`express-rate-limit`).
- **Body:** `{ "email": string, "password": string }`
- **Responses:** `200` (sets HTTP-only cookie, returns user), `401` invalid credentials, `403` deactivated account (`isActive: false`), `429` rate limit exceeded.

### `POST /api/auth/logout`
Clears authentication cookie (`200`).

### `GET /api/auth/me`
Requires valid active session (`authenticate`).
- **Responses:** `200` `{ user }`, `401` missing/invalid token, `403` deactivated account.

### `PATCH /api/auth/me`
Requires valid active session. Allows updating own `name` and/or password (`currentPassword`, `newPassword`). Rejects `role` or `isActive` modifications (`400`).

---

## 3. Prediction & History CRUD (`Operator` and `Admin`)

All `/api/predictions*` routes require authentication AND role `Operator` or `Admin`. `Rider` requests receive `403 Forbidden`.

### `POST /api/predictions`
Validates the 12 ML input fields, forwards **only** those 12 fields to Python `POST ${ML_SERVICE_URL}/predict`, persists `{ userId, input, response, title, notes }` in MongoDB `prediction_history`, and returns the saved record (`201`).
- **Required 12 ML fields:** `date` (`YYYY-MM-DD`), `hour` (`0..23`), `temperature`, `max_temperature`, `min_temperature` (`min <= temperature <= max`), `wind_speed` (`>= 0`), `precipitation` (`>= 0`), `humidity` (`0..100`), `weather` (int), `sunshine` (`>= 0`), `season` (int `0..3`), `is_holiday` (`boolean`).
- **Optional metadata fields:** `title` (<= 150 chars), `notes` (<= 2000 chars).
- **Error mapping:** `400` invalid input, `422` Python holiday mismatch / validation, `502` malformed ML output, `503` ML service unreachable or model unloaded, `504` ML timeout.

### `GET /api/predictions`
Returns paginated history sorted newest-first (`createdAt: -1`).
- **Scope:** `Operator` sees own records only (`userId = req.user._id`). `Admin` sees system-wide records across all users (`userId` populated).
- **Query Params:** `page` (default 1), `limit` (1-100, default 10), `date` (`YYYY-MM-DD`), `startDate`, `endDate`, `demandProfile`, `recommendation`, `search` (case-insensitive substring match on `title`), `userId` (Admin filter).

### `GET /api/predictions/dashboard-summary`
Returns aggregate summary metrics (`totalPredictions`, `averagePredictedDemand`, `peakPredictedDemand`, `increaseRecommendations`) and latest 5 predictions scoped by role.

### `GET /api/predictions/:id`
Validates 24-char ObjectId (`400` invalid ID, `404` missing record, `403` non-owner Operator). Returns full record.

### `PATCH /api/predictions/:id`
Updates **only** `title` and/or `notes`. Rejects requests attempting to modify `input`, `response`, `userId`, or any other field (`400`). Ownership enforced (`403` non-owner Operator, `404` missing).

### `DELETE /api/predictions/:id`
Deletes only the specified prediction record after ObjectId and ownership checks (`400` invalid, `404` missing, `403` unauthorized). Does not modify the user account or sibling records.

---

## 4. Simplified Rider Insights (`Rider`, `Operator`, `Admin`)

### `GET /api/rider/insights`
Returns sanitized city-wide demand summary and top station demand estimates from recent stored forecasts (never exposes titles, notes, user IDs, or operator capacity controls).

### `POST /api/rider/estimate`
Validates the 12 ML fields and queries `${ML_SERVICE_URL}/predict` without writing to operator `prediction_history`. Returns simplified demand level (`Low`, `Moderate`, `High`, `Peak`), predicted trips, and station pickup estimates.

---

## 5. Admin User Management (`Admin` only)

All `/api/admin*` routes require role `Admin` (`403` for `Operator` and `Rider`).

### `GET /api/admin/users`
Paginated user list (`page`, `limit`, `role`, `isActive`, `search`). Never returns `passwordHash`.

### `PATCH /api/admin/users/:id/role`
Body: `{ "role": "Admin" | "Operator" | "Rider" }`. Prevents an Admin from demoting themselves (`400`).

### `PATCH /api/admin/users/:id/status`
Body: `{ "isActive": boolean }`. Prevents an Admin from deactivating themselves (`400`).
