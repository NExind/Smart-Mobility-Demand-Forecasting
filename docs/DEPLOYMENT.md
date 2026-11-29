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
| `CORS_ORIGIN` | Allowed frontend origin list (exact match, no trailing slash) | `http://127.0.0.1:3000,http://localhost:3000` |
| `LOGIN_RATE_LIMIT_WINDOW_MS` | Login limiter window (ms) | `900000` |
| `LOGIN_RATE_LIMIT_MAX` | Max login tries per window | `10` |
| `ML_SERVICE_URL` | Internal Python FastAPI URL | `http://127.0.0.1:8000` |
| `ML_SERVICE_TOKEN` | Shared Node <-> FastAPI auth token (>=32 chars in prod) | `<long-random-hex-string>` |
| `ML_REQUEST_TIMEOUT_MS` | Node-to-Python HTTP timeout | `10000` (local) / `85000` (Render Free) |
| `ENVIRONMENT` | Python environment marker (`production` fails closed without token) | `development` |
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
# PowerShell (Windows) — set matching ML_SERVICE_TOKEN in .env or shell to enforce auth locally
$env:MONGODB_ENABLED="false"
uvicorn main:app --host 127.0.0.1 --port 8000
```
```bash
# Bash (Linux/macOS)
MONGODB_ENABLED=false uvicorn main:app --host 127.0.0.1 --port 8000
```
*(In local development, `ML_SERVICE_TOKEN` is optional for standalone Python convenience; if set in `.env` or shell, both services automatically enforce `X-ML-Service-Token` verification. In production, missing tokens fail closed.)*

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
# Node.js backend & route tests (isolated smart_mobility_test_* DBs + mock ML)
npm test

# Python FastAPI service-authentication tests
pytest tests/ml_auth_test.py
```

---

## 5. Production Multi-Service Deployment Architecture (Render)

Never assume Render Free tier supports Private Services — Render restricts private networking (`type: pserv`) to **paid plans** (`Starter` and above). Choose one of the two documented Render configurations below depending on budget and reliability needs:

### Option A — Free Demonstration Deployment ([`render.yaml`](../render.yaml))

Intended **only for intermittent academic or portfolio demonstrations**, not reliable production traffic:
- **Node.js Web Service (`smart-mobility-web`, `type: web`, `plan: free`):** Public HTTPS frontend (`client/`) + REST API (`/api/*`).
- **Python FastAPI ML Service (`smart-mobility-ml`, `type: web`, `plan: free`):** Public Web Service endpoint protected on `/predict` and `/history*` by constant-time `X-ML-Service-Token` validation (`ML_SERVICE_TOKEN`), leaving only `/health` and `/` public for Render health probes.
- **Database:** MongoDB Atlas `M0` Free cluster.

**Render Free-Tier Constraints & Limitations:**
- **750 shared workspace instance hours/month:** Render's 750 free hours/month are **shared across all Free services in your workspace**. Running two free services continuously (`2 × 730 = 1,460` hrs/mo) would exhaust the allowance roughly halfway through the month. Rely on automatic idle spin-down and do not attach continuous keep-alive pingers to both services.
- **~50–60s cold start & accurate timeout behavior:** Free instances spin down after 15 minutes of inactivity and typically take **50–60 seconds** to boot (plus Python import/`joblib.load` and first inference under `0.1 CPU`). Render allows HTTP responses up to **100 minutes**, Node.js `server.requestTimeout` (`300s` default) only bounds receiving incoming client requests (`server.timeout` defaults to `0`), and Node's `fetch` (`undici`) defaults `headersTimeout`/`bodyTimeout` to `300s`. The actual Node-to-FastAPI limit is enforced solely by `ML_REQUEST_TIMEOUT_MS` via `AbortController` in [`mlService.js`](../server/services/mlService.js). `render.yaml` sets `ML_REQUEST_TIMEOUT_MS=85000` (`85s`) as sensible application-level protection against hung calls while covering typical single-service ML wakeups; however, if waking **both** free services (Node + Python ML) back-to-back or during `0.1 CPU` cold-start spikes, total user wait can exceed `85s` (`110–130s+`) and a single cold Python wakeup taking `>85s` will return `504`. Opening `/dashboard` first triggers `/api/health` (`3s` probe) to wake FastAPI asynchronously before submitting `/predict`.
- **512 MB RAM & 0.1 CPU (Unverified on Render Linux):** In local testing on **Windows**, a single-worker `uvicorn` process measured `~229.6 MB` WorkingSet (`656.5 MB` Windows virtual commit, `0.72 MB` `.pkl` artifact, `~112 MB` `tracemalloc` heap). However, Linux container RSS, allocator behavior, and peak memory under Render's **512 MB** cgroup limit have **not yet been measured in the target Render Linux environment**, so 512 MB compatibility is **not proven** until verified on Render itself. As a precaution, [`render.yaml`](../render.yaml) sets `OMP_NUM_THREADS=1` and `OPENBLAS_NUM_THREADS=1` and keeps `uvicorn` single-worker (`--workers 1` default). `0.1 CPU` also limits concurrent prediction throughput and amplifies cold-start import latency.
- **No private network:** Because Free instances lack private DNS, `ML_SERVICE_URL` uses the Python service's public `https://<ml-service>.onrender.com` URL. Setting `ENVIRONMENT=production` (or `RENDER=true`) plus a strong >=32-character `ML_SERVICE_TOKEN` on **both** services ensures unauthenticated internet callers cannot execute `/predict`.
- **Atlas IP Allowlist:** Free Web Services share dynamic outbound IPs, so M0 demos typically require temporary Atlas IP allowlist rules during demo windows (replace with restricted egress IPs / VPC peering in production).

### Option B — Reliable Production Hosting ([`render.private.yaml`](../render.private.yaml))

Recommended for reliable, low-latency, multi-user hosting:
- **Node.js Web Service (`smart-mobility-web`, `type: web`, `plan: starter`+):** Always-on public HTTPS service (`ML_REQUEST_TIMEOUT_MS=15000`) — no spin-down delays or shared 750-hour exhaustion.
- **Python FastAPI ML Service (`smart-mobility-ml`, `type: pserv`, `plan: starter`+):** Render Private Service (no public URL; unreachable from the internet). Node.js connects over Render's internal network (`ML_SERVICE_URL=http://<private-service-host>:<port>`) **plus** `ML_SERVICE_TOKEN` defense-in-depth.
- **Database:** Paid MongoDB Atlas tier (`M10`+ or IP-restricted cluster) with static outbound IPs / private networking allowlisted strictly to the Node.js service.

**Cost & Plan Requirements:**
- Render Private Services (`type: pserv`) and always-on Web Services are **not available on Free tier** and require paid instance plans (`Starter`+ per service) plus any applicable MongoDB Atlas tier.

---

## 6. Production Configuration Checklist

Verify every setting below before deploying:
1. **`CORS_ORIGIN`:** Must match the exact browser origin(s), e.g. `https://smart-mobility-web.onrender.com` (no trailing slash). Missing `CORS_ORIGIN` fails `validateEnv()` in production and would block same-origin browser `POST`/`PATCH`/`DELETE` requests.
2. **`COOKIE_SECURE`:** Set `COOKIE_SECURE=true` (also automatic when `NODE_ENV=production`) behind HTTPS; `trust proxy` (`app.set('trust proxy', 1)`) is enabled automatically in production.
3. **`JWT_SECRET`:** Unique random secret >=32 chars (never the `.env.example` placeholder; `validateEnv()` rejects weak/placeholder values in production).
4. **`ML_SERVICE_TOKEN`:** Identical random secret >=32 chars configured on **both** Node.js and Python services (`validateEnv()` enforces it in production; FastAPI uses `hmac.compare_digest` and fails closed with `503` if unset or `401`/`403` if missing/invalid).
5. **`MONGODB_URI` & `MONGODB_ENABLED`:** Set `MONGODB_URI` **only** on the Node.js service (Atlas SCRAM user with least privilege on `smart_mobility`). Keep `MONGODB_ENABLED=false` on Python FastAPI.
6. **Health Checks:** Render probes `GET /api/health` (Node.js) and `GET /health` (Python Web Service); neither endpoint exposes secrets or prediction inference.
