from contextlib import asynccontextmanager
from datetime import datetime, timezone
import hmac
import math
import os
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException
import joblib
import pandas as pd
from pydantic import BaseModel, Field, field_validator, model_validator

ARTIFACT_PATH = Path(__file__).resolve().parent / "artifacts" / "bike_demand_model.pkl"
SAFETY_BUFFER = 1.2
BASELINE_THRESHOLD = 0.15

artifact: dict[str, Any] | None = None


def load_model() -> None:
    """Load the trained scikit-learn bundle from disk if available."""
    global artifact
    artifact = joblib.load(ARTIFACT_PATH) if ARTIFACT_PATH.exists() else None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model()
    yield


app = FastAPI(
    title="Smart Mobility Demand Forecasting API",
    version="1.0.0",
    lifespan=lifespan,
)


def verify_service_token(
    x_ml_service_token: str | None = Header(default=None, alias="X-ML-Service-Token"),
) -> None:
    """Enforce X-ML-Service-Token when ML_SERVICE_TOKEN is set."""
    expected = os.environ.get("ML_SERVICE_TOKEN", "").strip()
    if not expected:
        if os.environ.get("ENVIRONMENT") == "production":
            raise HTTPException(status_code=503, detail="ML_SERVICE_TOKEN is required in production.")
        return
    if not x_ml_service_token:
        raise HTTPException(status_code=401, detail="Missing service authentication token.")
    if not hmac.compare_digest(x_ml_service_token, expected):
        raise HTTPException(status_code=403, detail="Invalid service authentication token.")


class PredictRequest(BaseModel):
    date: str
    hour: int = Field(..., ge=0, le=23)
    temperature: float
    max_temperature: float
    min_temperature: float
    wind_speed: float = Field(..., ge=0)
    precipitation: float = Field(..., ge=0)
    humidity: float = Field(..., ge=0, le=100)
    weather: int
    sunshine: float = Field(..., ge=0)
    season: int
    is_holiday: bool

    @field_validator("date")
    @classmethod
    def check_date(cls, value: str) -> str:
        datetime.strptime(value, "%Y-%m-%d")
        return value

    @field_validator(
        "temperature",
        "max_temperature",
        "min_temperature",
        "wind_speed",
        "precipitation",
        "humidity",
        "sunshine",
    )
    @classmethod
    def check_finite(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Numerical inputs must be finite")
        return value

    @model_validator(mode="after")
    def check_temperatures(self) -> "PredictRequest":
        if self.min_temperature > self.max_temperature:
            raise ValueError("min_temperature must not exceed max_temperature")
        if not (self.min_temperature <= self.temperature <= self.max_temperature):
            raise ValueError("temperature must lie between min_temperature and max_temperature")
        return self


def build_features(req: PredictRequest) -> tuple[pd.Timestamp, int, dict[str, Any]]:
    """Build the feature row expected by the trained clustering and regression pipelines."""
    ts = pd.Timestamp(req.date).normalize() + pd.Timedelta(hours=req.hour)
    dow = int(ts.dayofweek)
    month = int(ts.month)
    doy = int(ts.dayofyear)

    features = {
        "temperature": float(req.temperature),
        "max_temperature": float(req.max_temperature),
        "min_temperature": float(req.min_temperature),
        "wind_speed": float(req.wind_speed),
        "precipitation": float(req.precipitation),
        "humidity": float(req.humidity),
        "sunshine": float(req.sunshine),
        "hour_sin": math.sin(2 * math.pi * req.hour / 24),
        "hour_cos": math.cos(2 * math.pi * req.hour / 24),
        "dow_sin": math.sin(2 * math.pi * dow / 7),
        "dow_cos": math.cos(2 * math.pi * dow / 7),
        "month_sin": math.sin(2 * math.pi * (month - 1) / 12),
        "month_cos": math.cos(2 * math.pi * (month - 1) / 12),
        "day_of_year_sin": math.sin(2 * math.pi * (doy - 1) / 365.25),
        "day_of_year_cos": math.cos(2 * math.pi * (doy - 1) / 365.25),
        "is_holiday": int(req.is_holiday),
        "is_weekend": int(dow >= 5),
        "weather_code": str(req.weather),
        "season": str(req.season),
    }
    return ts, dow, features


def check_warnings(ts: pd.Timestamp, req: PredictRequest, art: dict[str, Any]) -> list[str]:
    """Check dataset coverage, holiday consistency, and unseen categorical codes."""
    warnings_list: list[str] = []

    holiday_lookup = art.get("holiday_lookup", {})
    if req.date in holiday_lookup and req.is_holiday != bool(holiday_lookup[req.date]):
        expected = "a holiday" if holiday_lookup[req.date] else "not a holiday"
        raise HTTPException(
            status_code=422,
            detail=f"Holiday mismatch for {req.date}: dataset records this date as {expected}.",
        )

    try:
        ds_start, ds_end = pd.Timestamp(art["dataset_start"]), pd.Timestamp(art["dataset_end"])
        tr_start, tr_end = pd.Timestamp(art["training_start"]), pd.Timestamp(art["training_end"])
        if ts < ds_start or ts > ds_end:
            warnings_list.append(
                f"Date/hour ({ts}) is outside dataset coverage ({art['dataset_start']} to {art['dataset_end']})."
            )
        elif ts < tr_start or ts > tr_end:
            warnings_list.append(
                f"Date/hour ({ts}) falls in the held-out evaluation period (not used in training)."
            )
    except Exception:
        pass

    if req.weather not in art.get("known_weather_codes", []):
        warnings_list.append(f"Weather code {req.weather} was not seen during training.")
    if req.season not in art.get("known_season_codes", []):
        warnings_list.append(f"Season code {req.season} was not seen during training.")

    return warnings_list


@app.get("/")
def root():
    return {
        "project": "Smart Mobility Demand Forecasting",
        "model_loaded": artifact is not None,
        "endpoints": ["GET /", "GET /health", "POST /predict"],
    }


@app.get("/health")
def health():
    model_ok = artifact is not None
    return {
        "status": "healthy" if model_ok else "degraded",
        "model_loaded": model_ok,
        "stations_in_training": artifact.get("station_count") if model_ok else 0,
    }


@app.post("/predict", dependencies=[Depends(verify_service_token)])
def predict(req: PredictRequest):
    if artifact is None:
        raise HTTPException(status_code=503, detail="Model not loaded. Run train_model.py first.")

    ts, dow, row = build_features(req)
    warnings_list = check_warnings(ts, req, artifact)

    # 1. Assign K-Means contextual demand profile
    cluster_cols = artifact["cluster_numeric_features"] + artifact["cluster_categorical_features"]
    cluster_X = artifact["cluster_preprocessor"].transform(pd.DataFrame([row])[cluster_cols])
    cluster_id = int(artifact["kmeans"].predict(cluster_X)[0])
    demand_profile = artifact["cluster_label_map"][cluster_id]
    row["demand_profile"] = demand_profile

    # 2. Predict hourly city-wide bicycle departures
    model_cols = artifact["model_numeric_features"] + artifact["model_categorical_features"]
    raw_pred = float(artifact["model"].predict(pd.DataFrame([row])[model_cols])[0])
    predicted_demand = round(max(0.0, raw_pred), 2)

    # 3. Compare with weekday-hour baseline and compute fleet capacity
    baseline = round(
        artifact["baseline_by_dow_hour"].get((dow, req.hour), artifact["overall_training_mean"]),
        2,
    )
    mean_duration = float(artifact["mean_trip_duration_minutes"])
    safety_buffer = float(artifact.get("safety_buffer", SAFETY_BUFFER))
    concurrent = round(predicted_demand * mean_duration / 60.0, 2)
    recommended_capacity = round(concurrent * safety_buffer, 2)

    pct_diff = (predicted_demand - baseline) / baseline if baseline > 0 else (0.0 if predicted_demand == 0 else 1.0)
    if pct_diff >= BASELINE_THRESHOLD:
        recommendation = "Increase bicycle availability"
    elif pct_diff <= -BASELINE_THRESHOLD:
        recommendation = "Reduce excess bicycle availability"
    else:
        recommendation = "Maintain current bicycle availability"

    # 4. Allocate demand across top historical stations
    shares = artifact["station_share_lookup"].get((dow, req.hour), artifact["global_station_shares"])
    top_stations = [
        {
            "station_id": s["station_id"],
            "station_name": s["station_name"],
            "historical_share_pct": round(s["share"] * 100, 2),
            "expected_pickups": round(predicted_demand * s["share"], 2),
        }
        for s in shares
    ]
    allocated_share = sum(s["share"] for s in shares)
    remaining_share = max(0.0, 1.0 - allocated_share)

    return {
        "input": {
            "date": req.date,
            "hour": req.hour,
            "day_of_week": dow,
            "day_name": ts.day_name(),
            "is_weekend": dow >= 5,
        },
        "prediction": {
            "predicted_hourly_bicycle_trips": predicted_demand,
            "demand_profile": demand_profile,
            "profile_average_demand": round(artifact["cluster_demand_means"].get(cluster_id, 0.0), 2),
            "profile_description": (
                "Contextual profile assigned by K-Means clustering on time and weather; "
                "trips are predicted by the regression model."
            ),
        },
        "baseline": {
            "weekday_hour_baseline_demand": baseline,
            "difference_from_baseline_pct": round(pct_diff * 100, 2),
        },
        "capacity": {
            "recommendation": recommendation,
            "estimated_concurrent_bicycles": concurrent,
            "recommended_concurrent_capacity": recommended_capacity,
            "mean_trip_duration_minutes": round(mean_duration, 2),
            "safety_buffer_pct": round((safety_buffer - 1) * 100),
        },
        "station_allocation": {
            "method": "Historical weekday/hour pickup share distribution across Bergen stations.",
            "top_stations": top_stations,
            "remaining_stations": {
                "share_pct": round(remaining_share * 100, 2),
                "expected_pickups": round(predicted_demand * remaining_share, 2),
            },
        },
        "training_period": {
            "start": artifact.get("training_start", ""),
            "end": artifact.get("training_end", ""),
        },
        "warnings": warnings_list,
        "created_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"),
        "prediction_record_id": None,
    }


if __name__ == "__main__":
    import uvicorn

    default_host = "0.0.0.0" if os.environ.get("ENVIRONMENT") == "production" else "127.0.0.1"
    host = os.environ.get("HOST", default_host)
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("main:app", host=host, port=port, reload=False)
