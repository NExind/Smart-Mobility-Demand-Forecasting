# Setup, Dual-Service Development & Deployment Guide

## 1. Architecture Summary

```text
Browser (HTML5 / CSS3 / Vanilla JS)
   │  HTTP + HttpOnly JWT Cookie (same-origin)
   ▼
Node.js / Express Application Server (server/)  ──► MongoDB (users, prediction_history)
   │  Internal HTTP POST ${ML_SERVICE_URL}/predict
   ▼
Python FastAPI ML Service (main.py, MONGODB_ENABLED=false) ──► artifacts/bike_demand_model.pkl
```

- **Browser isolation:** The frontend never connects directly to MongoDB or the Python FastAPI service.
- **Single history owner:** Run Python with `MONGODB_ENABLED=false` so Node.js/Mongoose owns `users` and user-scoped `prediction_history` without duplicate writes.

---

## 2. MongoDB Setup

### Local MongoDB
1. Install MongoDB Community Server (or run via Docker: `docker run -d --name smart-mobility-mongo -p 127.0.0.1:27017:27017 mongo:7`).
2. Ensure the service listens only on loopback (`127.0.0.1:27017`) in local development — **never bind MongoDB publicly to `0.0.0.0` without authentication**.
3. Configure `MONGODB_URI=mongodb://127.0.0.1:27017/smart_mobility` in `.env`.

### Cloud MongoDB Atlas (Production)
1. Provision a MongoDB Atlas cluster in the same cloud region as your Node.js service.
2. Enable SCRAM authentication with a dedicated least-privilege database user (`readWrite` on `smart_mobility`).
3. Configure Atlas Network Access to allowlist **only** your Node.js service egress IPs or private VPC endpoint (never `0.0.0.0/0`).

---

## 3. Environment Configuration (`.env`)

Copy `.env.example` to `.env` before running locally (never commit `.env` to Git):

| Variable | Purpose | Example Local Value |
|---|---|---|
| `NODE_ENV` | Runtime mode | `development` |
| `PORT` | Node.js HTTP port | `3000` |
| `MONGODB_URI` | Mongoose connection string | `mongodb://127.0.0.1:27017/smart_mobility` |
| `JWT_SECRET` | HS256 signing secret (>=32 chars in prod) | `<long-random-hex-string>` |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `COOKIE_NAME` | Auth cookie identifier | `sm_auth_token` |
| `COOKIE_SECURE` | Set `true` behind HTTPS in production | `false` |
| `BCRYPT_SALT_ROUNDS` | Password hashing cost factor | `12` |
| `CORS_ORIGIN` | Allowed frontend origin list | `http://127.0.0.1:3000,http://localhost:3000` |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | Login limiter window (ms) | `900000` |
| `LOGIN_RATE_LIMIT_MAX` | Max login tries per window | `10` |
| `ML_SERVICE_URL` | Internal Python FastAPI URL | `http://127.0.0.1:8000` |
| `ML_REQUEST_TIMEOUT_MS` | Node-to-Python HTTP timeout | `10000` |
| `MONGODB_ENABLED` | Python DB write toggle | `false` |

---

## 4. Running Locally (Python ML Service + Node.js Server Together)

### Prerequisites
- Node.js >= 20 and npm
- Python >= 3.10 with `pip install -r requirements.txt`
- Trained artifact at `artifacts/bike_demand_model.pkl` (already committed; regenerate with `python train_model.py` if needed)
- Running MongoDB instance

### Installation
```bash
npm install
pip install -r requirements.txt
```

### Start Services in Two Terminals

**Terminal 1 — Python ML Service (inference-only mode):**
```powershell
# PowerShell (Windows)
$env:MONGODB_ENABLED="false"
uvicorn main:app --host 127.0.0.1 --port 8000
```
```bash
# Bash (Linux/macOS)
MONGODB_ENABLED=false uvicorn main:app --host 127.0.0.1 --port 8000
```

**Terminal 2 — Node.js Application Backend & Frontend:**
```bash
npm start
# Or for auto-reload during development:
npm run dev
```

Verify both services via `GET http://127.0.0.1:3000/api/health`, then open `http://127.0.0.1:3000/login` in your browser.

### Optional: Seed Initial Evaluation Accounts
Public registration (`/register`) creates `Rider` accounts only. To bootstrap an initial `Admin` and `Operator` locally using environment variables (no hardcoded credentials):

```powershell
$env:SEED_ADMIN_EMAIL="admin@local.test"
$env:SEED_ADMIN_PASSWORD="ChangeMeAdmin123!"
$env:SEED_OPERATOR_EMAIL="operator@local.test"
$env:SEED_OPERATOR_PASSWORD="ChangeMeOperator123!"
npm run seed
```

### Automated Tests
```bash
npm test
```
Tests run against isolated `smart_mobility_test_*` databases and a local HTTP mock for the Python ML service, dropping test databases when done.

---

## 5. Production Multi-Service Deployment Architecture

Deploy as **two cooperating services** plus a **private managed MongoDB database**:

1. **Python ML Inference Service (Private / Internal Service)**
   - **Runtime:** Python (`requirements.txt`), start command `uvicorn main:app --host 0.0.0.0 --port $PORT`.
   - **Environment:** `MONGODB_ENABLED=false`. No `MONGODB_URI` needed on this service.
   - **Network Exposure:** Deploy on an internal/private network (e.g., Render Private Service or internal Docker/Kubernetes Service DNS such as `http://ml-service:8000`). Do not expose it directly to end users.

2. **Node.js Web Application Service (Public HTTPS Service)**
   - **Runtime:** Node.js (`package.json`), build `npm ci --omit=dev`, start `npm start`.
   - **Serves:** Static vanilla frontend (`client/`) + `/api/*` REST API under unified origin (eliminates cross-domain cookie friction).
   - **Environment:** `NODE_ENV=production`, `COOKIE_SECURE=true`, strong 64-byte `JWT_SECRET`, `CORS_ORIGIN=https://<your-app-domain>`, private `MONGODB_URI`, internal `ML_SERVICE_URL=http://<private-ml-host>:<port>`.
   - **TLS & Proxy:** Behind Render/Nginx TLS terminator (`trust proxy` automatically enabled when `NODE_ENV=production`).

3. **MongoDB Database**
   - Private Atlas cluster or VPC-restricted MongoDB instance accessible only from the Node.js application service.
