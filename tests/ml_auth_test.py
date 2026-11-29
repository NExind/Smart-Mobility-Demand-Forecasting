import os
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


def _reset_env(monkeypatch):
    for key in (
        "ML_SERVICE_TOKEN",
        "ENVIRONMENT",
        "APP_ENV",
        "NODE_ENV",
        "RENDER",
        "ML_SERVICE_REQUIRE_TOKEN",
        "MONGODB_ENABLED",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("MONGODB_ENABLED", "false")


def test_predict_succeeds_with_valid_ml_service_token(monkeypatch):
    _reset_env(monkeypatch)
    secret = "valid-ml-service-secret-token-1234567890"
    monkeypatch.setenv("ML_SERVICE_TOKEN", secret)
    main.startup()

    client = TestClient(main.app)
    res = client.post(
        "/predict",
        json=VALID_PAYLOAD,
        headers={"X-ML-Service-Token": secret},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["prediction"]["predicted_hourly_bicycle_trips"] >= 0
    assert data["prediction_record_id"] is None


def test_predict_and_history_reject_invalid_token_without_leaking_secret(monkeypatch):
    _reset_env(monkeypatch)
    secret = "expected-secret-token-9876543210"
    wrong = "wrong-provided-token-0000000000"
    monkeypatch.setenv("ML_SERVICE_TOKEN", secret)
    main.startup()

    client = TestClient(main.app)
    for method, url, kwargs in (
        ("POST", "/predict", {"json": VALID_PAYLOAD}),
        ("GET", "/history", {}),
        ("GET", "/history/507f1f77bcf86cd799439011", {}),
    ):
        res = client.request(
            method,
            url,
            headers={"X-ML-Service-Token": wrong},
            **kwargs,
        )
        assert res.status_code == 403
        assert secret not in res.text
        assert wrong not in res.text


def test_predict_and_history_reject_missing_token_when_configured(monkeypatch):
    _reset_env(monkeypatch)
    secret = "configured-ml-service-secret-123456"
    monkeypatch.setenv("ML_SERVICE_TOKEN", secret)
    main.startup()

    client = TestClient(main.app)
    for method, url, kwargs in (
        ("POST", "/predict", {"json": VALID_PAYLOAD}),
        ("GET", "/history", {}),
        ("GET", "/history/507f1f77bcf86cd799439011", {}),
    ):
        res = client.request(method, url, **kwargs)
        assert res.status_code == 401
        assert secret not in res.text


def test_production_fails_closed_when_ml_service_token_missing(monkeypatch):
    _reset_env(monkeypatch)
    monkeypatch.setenv("ENVIRONMENT", "production")
    main.startup()

    client = TestClient(main.app)
    res_predict = client.post("/predict", json=VALID_PAYLOAD)
    assert res_predict.status_code == 503

    res_history = client.get("/history")
    assert res_history.status_code == 503

    res_health = client.get("/health")
    assert res_health.status_code == 200
    health_data = res_health.json()
    assert health_data["status"] == "degraded"
    assert health_data["service_auth"]["required"] is True
    assert health_data["service_auth"]["configured"] is False


def test_render_env_marker_also_fails_closed_when_token_missing(monkeypatch):
    _reset_env(monkeypatch)
    monkeypatch.setenv("RENDER", "true")
    main.startup()

    client = TestClient(main.app)
    res_predict = client.post("/predict", json=VALID_PAYLOAD)
    assert res_predict.status_code == 503


def test_local_development_remains_convenient_when_token_unset(monkeypatch):
    _reset_env(monkeypatch)
    main.startup()

    client = TestClient(main.app)
    res_predict = client.post("/predict", json=VALID_PAYLOAD)
    assert res_predict.status_code == 200

    res_health = client.get("/health")
    assert res_health.status_code == 200
    assert res_health.json()["status"] == "healthy"
    assert res_health.json()["service_auth"]["required"] is False


def test_health_and_root_stay_usable_without_token_or_leaking_protected_info(monkeypatch):
    _reset_env(monkeypatch)
    secret = "top-secret-token-never-exposed-in-health"
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("ML_SERVICE_TOKEN", secret)
    main.startup()

    client = TestClient(main.app)
    res_root = client.get("/")
    assert res_root.status_code == 200
    assert res_root.json()["service_auth_required"] is True
    assert secret not in res_root.text

    res_health = client.get("/health")
    assert res_health.status_code == 200
    body = res_health.json()
    assert body["status"] == "healthy"
    assert body["model_loaded"] is True
    assert body["service_auth"] == {"required": True, "configured": True}
    assert secret not in res_health.text
