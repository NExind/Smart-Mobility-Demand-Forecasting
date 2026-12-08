# Smart Mobility Demand Forecasting

Full-stack urban bicycle-sharing demand forecasting and fleet capacity allocation system built with **Node.js / Express**, **MySQL**, **Vanilla HTML5 / CSS3 / JavaScript + Leaflet**, and **Python FastAPI + scikit-learn**.

## Stack

- **Backend & UI Host:** Node.js + Express (`server/`)
- **Database:** MySQL 8.x (`users`, `predictions` — auto-created and seeded on startup; supports `DATABASE_URL` + `DB_SSL`)
- **Frontend:** Vanilla HTML/CSS/JS + self-hosted Leaflet (`client/`)
- **ML Inference Service:** Python FastAPI + scikit-learn K-Means & HistGradientBoostingRegressor (`main.py`)

## Quick Start

1. Configure `.env` (copy `.env.example` to `.env` and set `DB_PASSWORD` or `DATABASE_URL`).
2. Install dependencies:
   ```powershell
   npm install
   pip install -r requirements.txt
   ```
3. Start the Python ML service (Terminal 1):
   ```powershell
   npm run ml
   ```
4. Start the Node.js server (Terminal 2):
   ```powershell
   npm start
   ```
5. Open `http://127.0.0.1:3000/` in your browser.

## Deployment (Render)

[`render.yaml`](render.yaml) configures two coordinated Render web services:
- **`smart-mobility-ml`**: FastAPI service started with `uvicorn main:app --host 0.0.0.0 --port $PORT` (health probe `/health`).
- **`smart-mobility-web`**: Express + MySQL portal started with `npm start` (health probe `/api/health`), configured via `DATABASE_URL`, `DB_SSL=true`, `ML_SERVICE_URL`, and `ML_SERVICE_TOKEN`.

## Tests

```powershell
npm test
python -m pytest tests -v
```

## Retraining (Optional)

Pre-trained artifacts live in `artifacts/`. To retrain from the Bergen dataset CSV (`data/a.csv`):

```powershell
python train_model.py
python export_station_heatmap.py
```
