# Setup, MySQL Migrations, Dual-Service Development & Deployment Guide

## 1. Architecture Summary

```text
Browser (Admin UI — HTML5 / CSS3 / Vanilla JS + Leaflet.js)
   │  Same-Origin HTTP
   ▼
Node.js / Express Admin Server (server/)  ──► MySQL (users, prediction_history, prediction_station_allocations)
   │  Internal HTTP POST ${ML_SERVICE_URL}/predict + X-ML-Service-Token
   ▼
Python FastAPI ML Service (main.py, stateless) ──► artifacts/bike_demand_model.pkl
```

- **Single Stakeholder (Admin):** `/` opens directly into the Admin Dashboard with user management (`/admin/users`), interactive map predictions (`/predict`), and system-wide history (`/history`).
- **Browser isolation:** The frontend never connects directly to MySQL or the Python FastAPI service.
- **Stateless ML Service:** Python FastAPI handles ML inference only; Node.js owns all MySQL reads, writes, migrations, and seeding.

---

## 2. MySQL Setup & Migrations

### Local MySQL (MySQL 8.x LTS Recommended)
1. Install **MySQL Community Server 8.4** (or run via Docker: `docker run -d --name smart-mobility-mysql -p 127.0.0.1:3306:3306 -e MYSQL_ROOT_PASSWORD=your_password mysql:8.4`).
2. Ensure MySQL listens on loopback (`127.0.0.1:3306`) for local development.
3. Configure `.env` with `DB_HOST=127.0.0.1`, `DB_PORT=3306`, `DB_NAME=smart_mobility`, `DB_USER=root`, `DB_PASSWORD=<your_password>` (or set `DATABASE_URL`).
4. Run schema migrations and idempotent default user seeding:
   ```powershell
   npm run migrate
   npm run seed
   ```
   - `npm run migrate` creates the `smart_mobility` database if missing, creates `schema_migrations`, and applies SQL files in `server/db/migrations/` (creating `users`, `prediction_history`, and `prediction_station_allocations` with foreign keys, check constraints, and indexes).
   - `npm run seed` idempotently inserts the initial default users (`System Administrator` [`Admin`], `Fleet Operator` [`Operator`], `City Rider` [`Rider`]) without duplicating records or overwriting subsequent Admin edits.

### Managed Cloud MySQL (Production / Render)
1. Provision a managed MySQL 8.x instance (e.g., Aiven, Railway, DigitalOcean Managed MySQL, AWS RDS, or Azure Database for MySQL) and restrict network access to your Render egress IPs / private link.
2. Configure `DATABASE_URL` (or `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`) and `DB_SSL=true`.
3. Render start commands in `render.yaml` and `render.private.yaml` run `npm run migrate && npm run seed && npm start` so migrations and baseline users apply safely before serving requests.

---

## 3. Environment Configuration (`.env`)

Copy `.env.example` to `.env` before running locally (never commit `.env` to Git):

| Variable | Purpose | Example Local Value |
|---|---|---|
| `NODE_ENV` | Runtime mode | `development` |
| `HOST` | Express bind address (defaults to `127.0.0.1` in dev, `0.0.0.0` in prod) | `127.0.0.1` |
| `PORT` | Node.js HTTP port | `3000` |
| `DB_HOST` | MySQL hostname | `127.0.0.1` |
| `DB_PORT` | MySQL port | `3306` |
| `DB_NAME` | MySQL schema name | `smart_mobility` |
| `DB_USER` | MySQL username | `root` |
| `DB_PASSWORD` | MySQL password (required in prod) | `<local-mysql-password>` |
| `DB_SSL` | Enable TLS for MySQL connections | `false` (`true` in cloud) |
| `DATABASE_URL` | Optional `mysql://...` connection string overriding `DB_*` | *(optional)* |
| `CORS_ORIGIN` | Allowed frontend origin list (exact match, no trailing slash) | `http://127.0.0.1:3000,http://localhost:3000` |
| `ALLOW_UNAUTHENTICATED_ADMIN` | Production safety acknowledgement | `false` (`true` only behind VPN/Access proxy) |
| `ML_SERVICE_URL` | Internal Python FastAPI URL | `http://127.0.0.1:8000` |
| `ML_SERVICE_TOKEN` | Shared Node <-> FastAPI auth token (>=32 chars in prod) | `<long-random-hex-string>` |
| `ML_REQUEST_TIMEOUT_MS` | Node-to-Python HTTP timeout | `10000` (local) / `85000` (Render Free) |
| `ENVIRONMENT` | Python environment marker (`production` fails closed without token) | `development` |

---

## 4. Running Locally

### Prerequisites
- Node.js >= 20 and npm
- Python 3.14 (per `.python-version`) with `pip install -r requirements.txt`
- Trained artifact at `artifacts/bike_demand_model.pkl`
- Running MySQL 8.x instance

### Installation, Migration & Seed
```bash
npm install
pip install -r requirements.txt
npm run migrate
npm run seed
```

### Start Services in Two Terminals

**Terminal 1 — Python ML Service:**
```powershell
npm run ml
```
*(In local development, `ML_SERVICE_TOKEN` is optional for standalone Python convenience; if set in `.env` or shell, both services enforce `X-ML-Service-Token` verification. In production, missing tokens fail closed.)*

**Terminal 2 — Node.js Admin Application & UI:**
```bash
npm start
# Or for auto-reload during development:
npm run dev
```

Verify both services via `GET http://127.0.0.1:3000/api/health`, then open `http://127.0.0.1:3000/` in your browser.

### Automated Tests
```bash
# Node.js backend, MySQL migration/seed, Admin CRUD & map tests
npm test

# Python FastAPI service-authentication tests
python -m pytest tests -v
```

---

## 5. Production Multi-Service Deployment Architecture (Render) & Security Exposure Warning

> [!CAUTION]
> **Unauthenticated Admin Workspace Risk:** Because this application intentionally omits a login page and grants direct access to Admin user management (`/api/admin/users*`), prediction history deletion (`/api/predictions/*`), and ML compute, **never expose `smart-mobility-web` directly on the open public internet without perimeter access control.**
> Place the deployed web URL behind Cloudflare Zero Trust / Access, a VPN, IP allowlisting, or an authenticating reverse proxy before setting `ALLOW_UNAUTHENTICATED_ADMIN=true`. Without `ALLOW_UNAUTHENTICATED_ADMIN=true`, production startup fails closed.

### Option A — Free Demonstration Deployment ([`render.yaml`](../render.yaml))
Intended **only for controlled academic demonstrations behind perimeter access control**:
- **Node.js Web Service (`smart-mobility-web`, `plan: free`):** Runs `npm run migrate && npm run seed && npm start`. Set `ML_REQUEST_TIMEOUT_MS=85000`, `DB_SSL=true`, and `ALLOW_UNAUTHENTICATED_ADMIN=true` (only with access gating).
- **Python FastAPI ML Service (`smart-mobility-ml`, `plan: free`):** Protected on `/predict` by constant-time `X-ML-Service-Token` validation (`ML_SERVICE_TOKEN`), leaving only `/health` and `/` public for Render health probes.
- **Note on Render Free-Tier Limits:** 750 shared workspace instance hours/month, ~50–60s cold starts, 512 MB RAM and `0.1` CPU (`OMP_NUM_THREADS=1`, `OPENBLAS_NUM_THREADS=1`).

### Option B — Reliable Paid Hosting ([`render.private.yaml`](../render.private.yaml))
- **Node.js Web Service (`plan: starter`+):** Always-on HTTPS service behind corporate VPN/Zero Trust (`ML_REQUEST_TIMEOUT_MS=15000`).
- **Python FastAPI ML Service (`type: pserv`, `plan: starter`+):** Render Private Service unreachable from the public internet, accessed over Render's internal network plus `ML_SERVICE_TOKEN` defense-in-depth.

### Production Configuration Checklist
1. **`DATABASE_URL` & `DB_SSL=true`:** Point to your managed MySQL 8.x database; ensure migrations (`npm run migrate`) succeed cleanly.
2. **`ALLOW_UNAUTHENTICATED_ADMIN=true`:** Configure only after confirming network/edge access restriction in front of `smart-mobility-web`.
3. **`CORS_ORIGIN`:** Exact production browser origin(s) without trailing slash.
4. **`ML_SERVICE_TOKEN`:** Identical >=32-character secret on **both** Node.js and Python services.
