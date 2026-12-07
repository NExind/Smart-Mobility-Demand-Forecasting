# System Architecture & Technical Specifications

**Project:** Smart Mobility Demand Forecasting and Capacity Allocation  
**Implementation:** Admin-Operated Full-Stack Web Application (`Browser -> Node.js/Express -> MySQL` & `Node.js/Express -> Python FastAPI ML Service`)

---

## 1. High-Level System Overview

> **Note:** For REST endpoint contracts and deployment/migration instructions, see [`API.md`](API.md) and [`DEPLOYMENT.md`](DEPLOYMENT.md).

```
                ┌───────────────────────────────────────────────────────┐
                │   Browser — Admin UI (HTML5 / CSS3 / JS + Leaflet)    │
                │   Direct Dashboard, Map Coordinate Picker, History,   │
                │   and Admin User Management                           │
                └───────────────────────────┬───────────────────────────┘
                                            │ Same-Origin HTTP / JSON
                                            ▼
┌───────────────────────────────────────────────────────────────────────────────┐
│ Node.js / Express Admin Application Backend (server/)                         │
│  - Direct Admin Workspace APIs (/api/predictions*, /api/admin/users*)         │
│  - Input & Coordinate Validation, Helmet CSP (self-hosted Leaflet + OSM tiles)│
│  - mysql2 Connection Pooling, Versioned SQL Migrations & Idempotent Seed      │
└───────────────────────┬───────────────────────────────────────┬───────────────┘
                        │ mysql2/promise                        │ Internal HTTP POST /predict + X-ML-Service-Token
                        ▼                                       ▼
         ┌───────────────────────────────┐      ┌──────────────────────────────────────────────┐
         │ MySQL 8.x (smart_mobility)    │      │ Python FastAPI ML Service (main.py)          │
         │ - schema_migrations           │      │ - Stateless ML inference only                │
         │ - users (is_active flag)      │      │ - Constant-time ML_SERVICE_TOKEN auth        │
         │ - prediction_history (FK,geo) │      │ - Feature Engineering + Warnings             │
         │ - prediction_station_allocs   │      │ - K-Means + HistGradientBoosting (.pkl)      │
         └───────────────────────────────┘      │ - Baseline, Capacity & Station Allocation    │
                                                └──────────────────────────────────────────────┘
```

---

## 2. Machine Learning Architecture & Coordinate Transparency

### Stage 1: Unsupervised Contextual Clustering (K-Means)
- **Objective:** Discover contextual weather-calendar patterns rather than assuming rigid time-of-day blocks.
- **Input Features (19):** 7 meteorological metrics (`temperature`, `max_temperature`, `min_temperature`, `wind_speed`, `precipitation`, `humidity`, `sunshine`), 8 cyclic encodings (`hour_sin/cos`, `dow_sin/cos`, `month_sin/cos`, `day_of_year_sin/cos`), 2 binary flags (`is_holiday`, `is_weekend`), and 2 categorical features (`weather_code`, `season`).
- **Cluster Count:** $k=4$, initialized with $n_{\text{init}}=20$ and `random_state=42`.
- **Profiles:** Sorted by average training demand and assigned neutral labels (`Contextual demand profile 1` through `4`).

### Stage 2: Supervised Hourly Demand Regression (HistGradientBoosting)
- **Objective:** Predict total city-wide bicycle departures (classic + electric bikes).
- **Features (20):** Numerical context features + one-hot encoded categoricals (`weather_code`, `season`, and the assigned `demand_profile` from Stage 1).
- **Algorithm:** `HistGradientBoostingRegressor` with `learning_rate = 0.06`, `max_iter = 300`, `max_leaf_nodes = 20`, `min_samples_leaf = 25`, `l2_regularization = 2.0`, `early_stopping = True`.

### Map Coordinates (`latitude`, `longitude`) & Model Scope
- The Prediction Form embeds a **Leaflet.js + OpenStreetMap** map selector that captures `latitude` and `longitude` and stores them in `prediction_history`.
- **Important limitation:** Neither Stage 1 (K-Means) nor Stage 2 (`HistGradientBoostingRegressor`) includes geographic coordinates in `bike_demand_model.pkl` (trained purely on city-wide hourly Bergen time-series aggregates). Node.js forwards only the 12 weather/calendar fields to FastAPI and records `location_influences_model = false` transparently.

---

## 3. Capacity & Station Allocation Methodology

### Fleet Sizing & Concurrency
$$\text{Turnover Rate} = \frac{60}{\bar{d}} \quad (\text{trips per bicycle per hour})$$

$$\text{Estimated Concurrent Bicycles} = \frac{\hat{Y}}{\text{Turnover Rate}} = \frac{\hat{Y} \times \bar{d}}{60}$$

$$\text{Recommended Capacity} = \left\lceil \text{Estimated Concurrent Bicycles} \times (1 + \beta) \right\rceil$$

Where $\hat{Y}$ is predicted hourly departures, $\bar{d} = 14.68\text{ minutes}$, and $\beta = 0.20$.

### Station Pickup Distribution
Station allocation projects city-wide demand $\hat{Y}$ onto historical weekday/hour station pickup shares (`top_stations` stored relationally in `prediction_station_allocations`).

---

## 4. Relational Database Schema (MySQL 8.x via `mysql2`)

Schema creation is managed via SQL migrations in `server/db/migrations/`:
- **`schema_migrations`**: tracks applied migration versions (`version`, `name`, `applied_at`).
- **`users`**: `id` (`BIGINT UNSIGNED PK`), `name`, `email` (`UNIQUE`), `role` (`Admin | Operator | Rider`), `is_active`, timestamps.
- **`prediction_history`**: `id` (`BIGINT UNSIGNED PK`), `user_id` (`FK -> users.id ON DELETE RESTRICT`), `title`, `notes`, 12 normalized ML inputs, optional `latitude`/`longitude` (`location_influences_model` flag), normalized summary outputs, JSON metadata, timestamps.
- **`prediction_station_allocations`**: `id` (`BIGINT UNSIGNED PK`), `prediction_id` (`FK -> prediction_history.id ON DELETE CASCADE`), `rank_order`, `station_id`, `station_name`, `historical_share_pct`, `expected_pickups`.
