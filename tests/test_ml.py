import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient
import main

VALID_PAYLOAD = {
    "date": "2023-05-15",
    "hour": 8,
    "temperature": 14.2,
    "max_temperature": 17.0,
    "min_temperature": 10.5,
    "wind_speed": 2.8,
    "precipitation": 0.0,
    "humidity": 68.0,
    "weather": 3,
    "sunshine": 55.0,
    "season": 1,
    "is_holiday": False,
}


def test_health_and_root(monkeypatch):
    monkeypatch.delenv("ML_SERVICE_TOKEN", raising=False)
    with TestClient(main.app) as client:
        root = client.get("/")
        assert root.status_code == 200
        assert root.json()["model_loaded"] is True

        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"
        assert health.json()["model_loaded"] is True


def test_predict_and_validations(monkeypatch):
    monkeypatch.delenv("ML_SERVICE_TOKEN", raising=False)
    with TestClient(main.app) as client:
        res = client.post("/predict", json=VALID_PAYLOAD)
        assert res.status_code == 200
        body = res.json()
        assert body["prediction"]["predicted_hourly_bicycle_trips"] >= 0
        assert len(body["station_allocation"]["top_stations"]) > 0

        # Holiday mismatch on 2023-05-01 returns 422
        bad_holiday = client.post("/predict", json={**VALID_PAYLOAD, "date": "2023-05-01", "is_holiday": False})
        assert bad_holiday.status_code == 422

        # Temperature consistency validation returns 422
        bad_temp = client.post("/predict", json={**VALID_PAYLOAD, "temperature": 25.0})
        assert bad_temp.status_code == 422


def test_optional_service_token(monkeypatch):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "test-secret-token")
    with TestClient(main.app) as client:
        assert client.post("/predict", json=VALID_PAYLOAD).status_code == 401
        assert client.post("/predict", json=VALID_PAYLOAD, headers={"X-ML-Service-Token": "wrong"}).status_code == 403
        ok = client.post("/predict", json=VALID_PAYLOAD, headers={"X-ML-Service-Token": "test-secret-token"})
        assert ok.status_code == 200
