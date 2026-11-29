# System Architecture & Technical Specifications

**Project:** Smart Mobility Demand Forecasting and Capacity Allocation  
**Implementation:** Full-Stack Web Application (`Browser -> Node.js/Express -> MongoDB` & `Node.js/Express -> Python FastAPI ML Service`)

---

## 1. High-Level System Overview

> **Note:** For detailed REST endpoint contracts and multi-service deployment setup, also see [`API.md`](API.md) and [`DEPLOYMENT.md`](DEPLOYMENT.md).

```
                ┌───────────────────────────────────────────────┐
                │   Browser (Vanilla HTML5 / CSS3 / JS UI)      │
                └───────────────────────┬───────────────────────┘
                                        │ HTTPS / HttpOnly JWT Cookie
                                        ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│ Node.js / Express Application Backend (server/)                               │
│  - Authentication (bcrypt + JWT HttpOnly cookies + login rate limiter)        │
│  - RBAC Enforcement (Admin, Operator, Rider)                                  │
│  - Input Validation, Helmet CSP, Same-Origin & Operator-Injection Guards      │
│  - User & Prediction History CRUD + Rider Insights                            │
└───────────────────────┬───────────────────────────────────────┬───────────────┘
                        │ Mongoose (Users + History)            │ Internal HTTP POST /predict + X-ML-Service-Token
                        ▼                                       ▼
         ┌───────────────────────────────┐      ┌──────────────────────────────────────────────┐
         │ MongoDB (smart_mobility)      │      │ Python FastAPI ML Service (main.py)          │
         │ - users                       │      │ - MONGODB_ENABLED=false (stateless ML only)  │
         │ - prediction_history (userId) │      │ - Constant-time ML_SERVICE_TOKEN auth        │
         └───────────────────────────────┘      │ - Feature Engineering + Warnings             │
                                                │ - K-Means + HistGradientBoosting (.pkl)      │
                                                │ - Baseline, Capacity & Station Allocation    │
                                                └──────────────────────────────────────────────┘
```

---

## 2. Machine Learning Architecture

### Stage 1: Unsupervised Contextual Clustering (K-Means)
- **Objective:** Discover contextual weather-calendar patterns rather than assuming rigid time-of-day blocks.
- **Input Features (19):** 7 meteorological metrics (`temperature`, `max_temperature`, `min_temperature`, `wind_speed`, `precipitation`, `humidity`, `sunshine`), 8 cyclic encodings (`hour_sin/cos`, `dow_sin/cos`, `month_sin/cos`, `day_of_year_sin/cos`), 2 binary flags (`is_holiday`, `is_weekend`), and 2 categorical features (`weather_code`, `season`).
- **Cluster Count:** $k=4$, initialized with $n_{\text{init}}=20$ and `random_state=42`.
- **Profiles:** Sorted by average training demand and assigned neutral labels (`Contextual demand profile 1` through `4`).

### Stage 2: Supervised Hourly Demand Regression (HistGradientBoosting)
- **Objective:** Predict total city-wide bicycle departures (classic + electric bikes).
- **Features (20):** Numerical context features + one-hot encoded categoricals (`weather_code`, `season`, and the assigned `demand_profile` from Stage 1).
- **Algorithm:** `HistGradientBoostingRegressor` with:
  - `learning_rate = 0.06`
  - `max_iter = 300`
  - `max_leaf_nodes = 20`
  - `min_samples_leaf = 25`
  - `l2_regularization = 2.0`
  - `early_stopping = True`

---

## 3. Capacity & Station Allocation Methodology

### Fleet Sizing & Concurrency
Demand is converted from total hourly trip starts to concurrent bicycles in active service:

$$\text{Turnover Rate} = \frac{60}{\bar{d}} \quad (\text{trips per bicycle per hour})$$

$$\text{Estimated Concurrent Bicycles} = \frac{\hat{Y}}{\text{Turnover Rate}} = \frac{\hat{Y} \times \bar{d}}{60}$$

$$\text{Recommended Capacity} = \left\lceil \text{Estimated Concurrent Bicycles} \times (1 + \beta) \right\rceil$$

Where:
- $\hat{Y}$: Predicted hourly departures.
- $\bar{d}$: Mean bicycle trip duration ($14.68\text{ minutes}$ during training).
- $\beta$: Operational safety buffer ($0.20$, or $20\%$).

### Station Pickup Distribution
Station allocation is computed by projecting predicted city-wide demand $\hat{Y}$ onto the historical station pickup share distribution for that specific `(day_of_week, hour)`:

$$\hat{y}_{s} = \hat{Y} \times \omega_{s, \text{dow}, \text{hour}}$$

Where $\omega_{s, \text{dow}, \text{hour}}$ is the empirical proportion of departures originating at station $s$.

---

## 4. Database Schema (MongoDB via Mongoose)

Application collections reside in database `smart_mobility`:

- **`users`**: `_id`, `name`, `email` (unique index), `passwordHash` (`select: false`), `role` (`Admin` | `Operator` | `Rider`), `isActive`, `createdAt`, `updatedAt`.
- **`prediction_history`**: `_id`, `userId` (indexed ref to `users._id`), `input` (original 12-field ML request, immutable), `response` (complete ML output object, immutable), `title`, `notes`, `createdAt`, `updatedAt`.

When `POST /api/predictions` runs, Node.js persists `{ userId, input, response, title, notes }`. The Python FastAPI service runs with `MONGODB_ENABLED=false` to avoid duplicate unowned prediction writes.

See [`API.md`](API.md) for the exact request/response payloads and [`DEPLOYMENT.md`](DEPLOYMENT.md) for MongoDB setup.
