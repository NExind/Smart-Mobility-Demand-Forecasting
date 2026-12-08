from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.metrics import mean_absolute_error, mean_squared_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

RANDOM_STATE = 42
N_CLUSTERS = 4
TEST_FRACTION = 0.2
SAFETY_BUFFER = 1.2
TOP_STATIONS = 8
BIKE_TYPES = {"classic_bike", "electric_bike"}

ROOT = Path(__file__).resolve().parent
ARTIFACT_PATH = ROOT / "artifacts" / "bike_demand_model.pkl"
DATASET_CANDIDATES = [
    ROOT / "data" / "a.csv",
    ROOT / "a.csv",
]

WEATHER_NUMERIC = [
    "temperature",
    "max_temperature",
    "min_temperature",
    "wind_speed",
    "precipitation",
    "humidity",
    "sunshine",
]

NUMERIC_FEATURES = WEATHER_NUMERIC + [
    "hour_sin",
    "hour_cos",
    "dow_sin",
    "dow_cos",
    "month_sin",
    "month_cos",
    "day_of_year_sin",
    "day_of_year_cos",
    "is_holiday",
    "is_weekend",
]


def find_dataset() -> Path:
    path = next((p for p in DATASET_CANDIDATES if p.exists()), None)
    if path is None:
        raise FileNotFoundError("Dataset CSV not found in data/a.csv or a.csv")
    return path


def build_hourly_frame(raw: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame, pd.Series]:
    raw = raw.dropna(subset=["start_time", "vehicle_type"]).copy()
    raw["hour_start"] = raw["start_time"].dt.floor("h")
    raw["service_date"] = raw["start_time"].dt.normalize()

    bike_rows = raw[raw["vehicle_type"].isin(BIKE_TYPES)].copy()
    if bike_rows.empty:
        raise ValueError("No classic_bike or electric_bike rows found.")

    full_hours = pd.date_range(raw["hour_start"].min(), raw["hour_start"].max(), freq="h", name="hour_start")
    hourly = pd.DataFrame(index=full_hours)
    hourly["bike_demand"] = bike_rows.groupby("hour_start").size().reindex(full_hours, fill_value=0).astype(int)

    hourly_weather = raw.groupby("hour_start")[WEATHER_NUMERIC].median()
    daily_weather = raw.groupby("service_date")[WEATHER_NUMERIC].median()
    for col in WEATHER_NUMERIC:
        fallback = pd.Series([daily_weather.loc[t.normalize(), col] for t in full_hours], index=full_hours)
        hourly[col] = hourly_weather[col].reindex(full_hours).fillna(fallback).interpolate(method="time").ffill().bfill()

    hourly_code = raw.groupby("hour_start")["weather"].agg(lambda s: s.mode().iloc[0])
    daily_code = raw.groupby("service_date")["weather"].agg(lambda s: s.mode().iloc[0])
    code_fallback = pd.Series([daily_code.loc[t.normalize()] for t in full_hours], index=full_hours)
    hourly["weather_code"] = hourly_code.reindex(full_hours).fillna(code_fallback).ffill().bfill().astype(int).astype(str)

    daily_season = raw.groupby("service_date")["season"].agg(lambda s: s.mode().iloc[0])
    daily_holiday = raw.groupby("service_date")["is_holiday"].max()
    hourly["season"] = [str(int(daily_season.loc[t.normalize()])) for t in full_hours]
    hourly["is_holiday"] = [int(daily_holiday.loc[t.normalize()]) for t in full_hours]

    hourly["hour"] = hourly.index.hour
    hourly["day_of_week"] = hourly.index.dayofweek
    hourly["is_weekend"] = (hourly["day_of_week"] >= 5).astype(int)
    hourly["hour_sin"] = np.sin(2 * np.pi * hourly["hour"] / 24)
    hourly["hour_cos"] = np.cos(2 * np.pi * hourly["hour"] / 24)
    hourly["dow_sin"] = np.sin(2 * np.pi * hourly["day_of_week"] / 7)
    hourly["dow_cos"] = np.cos(2 * np.pi * hourly["day_of_week"] / 7)
    hourly["month_sin"] = np.sin(2 * np.pi * (hourly.index.month - 1) / 12)
    hourly["month_cos"] = np.cos(2 * np.pi * (hourly.index.month - 1) / 12)
    hourly["day_of_year_sin"] = np.sin(2 * np.pi * (hourly.index.dayofyear - 1) / 365.25)
    hourly["day_of_year_cos"] = np.cos(2 * np.pi * (hourly.index.dayofyear - 1) / 365.25)

    return hourly, bike_rows, daily_holiday


def top_station_shares(group: pd.DataFrame, name_map: dict[int, str]) -> list[dict]:
    counts = group.groupby("start_station_id").size().sort_values(ascending=False)
    total = int(counts.sum())
    return [
        {
            "station_id": int(sid),
            "station_name": str(name_map.get(int(sid), f"Station {int(sid)}")),
            "share": float(cnt / total) if total else 0.0,
        }
        for sid, cnt in counts.head(TOP_STATIONS).items()
    ]


def main() -> None:
    dataset_path = find_dataset()
    cols = [
        "start_time", "duration", "vehicle_type", "start_station_id", "start_station_name",
        *WEATHER_NUMERIC, "weather", "season", "is_holiday",
    ]
    raw = pd.read_csv(dataset_path, usecols=cols, parse_dates=["start_time"], low_memory=False)
    hourly, bike_rows, daily_holiday = build_hourly_frame(raw)

    split_idx = int(len(hourly) * (1 - TEST_FRACTION))
    split_ts = hourly.index[split_idx]
    train_df = hourly.iloc[:split_idx].copy()
    test_df = hourly.iloc[split_idx:].copy()

    # Stage 1: K-Means contextual clustering
    cluster_cats = ["weather_code", "season"]
    cluster_prep = ColumnTransformer(
        [
            ("num", StandardScaler(), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), cluster_cats),
        ],
        sparse_threshold=0.0,
    )
    train_ctx = cluster_prep.fit_transform(train_df[NUMERIC_FEATURES + cluster_cats])
    test_ctx = cluster_prep.transform(test_df[NUMERIC_FEATURES + cluster_cats])

    kmeans = KMeans(n_clusters=N_CLUSTERS, random_state=RANDOM_STATE, n_init=20)
    train_cids = kmeans.fit_predict(train_ctx)
    test_cids = kmeans.predict(test_ctx)

    cluster_means = (
        pd.DataFrame({"cid": train_cids, "y": train_df["bike_demand"].to_numpy()})
        .groupby("cid")["y"]
        .mean()
        .sort_values()
    )
    cluster_label_map = {
        int(cid): f"Contextual demand profile {rank + 1}"
        for rank, cid in enumerate(cluster_means.index)
    }
    train_df["demand_profile"] = [cluster_label_map[int(c)] for c in train_cids]
    test_df["demand_profile"] = [cluster_label_map[int(c)] for c in test_cids]

    # Stage 2: HistGradientBoosting regression
    model_cats = ["weather_code", "season", "demand_profile"]
    model_prep = ColumnTransformer(
        [
            ("num", "passthrough", NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), model_cats),
        ],
        sparse_threshold=0.0,
    )
    model = Pipeline([
        ("prep", model_prep),
        ("reg", HistGradientBoostingRegressor(
            learning_rate=0.06,
            max_iter=300,
            max_leaf_nodes=20,
            min_samples_leaf=25,
            l2_regularization=2.0,
            early_stopping=True,
            random_state=RANDOM_STATE,
        )),
    ])
    model.fit(train_df[NUMERIC_FEATURES + model_cats], train_df["bike_demand"])

    preds = np.maximum(0, model.predict(test_df[NUMERIC_FEATURES + model_cats]))
    actual = test_df["bike_demand"].to_numpy(dtype=float)
    print(f"Test MAE: {mean_absolute_error(actual, preds):.3f}, RMSE: {np.sqrt(mean_squared_error(actual, preds)):.3f}, R2: {r2_score(actual, preds):.3f}")

    # Station shares & trip duration from training period
    train_bikes = bike_rows[bike_rows["hour_start"] < split_ts].copy()
    train_bikes["dow"] = train_bikes["hour_start"].dt.dayofweek
    train_bikes["hour"] = train_bikes["hour_start"].dt.hour
    station_names = (
        train_bikes.groupby(["start_station_id", "start_station_name"]).size()
        .reset_index(name="n")
        .sort_values("n", ascending=False)
        .drop_duplicates("start_station_id")
        .set_index("start_station_id")["start_station_name"]
        .to_dict()
    )

    station_share_lookup = {
        (int(dow), int(hr)): top_station_shares(grp, station_names)
        for (dow, hr), grp in train_bikes.groupby(["dow", "hour"])
    }
    baseline_by_dow_hour = train_df.groupby(["day_of_week", "hour"])["bike_demand"].mean().to_dict()

    ARTIFACT_PATH.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(
        {
            "artifact_version": 2,
            "model": model,
            "cluster_preprocessor": cluster_prep,
            "kmeans": kmeans,
            "cluster_label_map": cluster_label_map,
            "cluster_demand_means": {int(k): float(v) for k, v in cluster_means.items()},
            "baseline_by_dow_hour": baseline_by_dow_hour,
            "overall_training_mean": float(train_df["bike_demand"].mean()),
            "mean_trip_duration_minutes": float(train_bikes["duration"].clip(lower=0).mean() / 60.0),
            "safety_buffer": SAFETY_BUFFER,
            "station_share_lookup": station_share_lookup,
            "global_station_shares": top_station_shares(train_bikes, station_names),
            "station_count": int(train_bikes["start_station_id"].nunique()),
            "model_numeric_features": NUMERIC_FEATURES,
            "model_categorical_features": model_cats,
            "cluster_numeric_features": NUMERIC_FEATURES,
            "cluster_categorical_features": cluster_cats,
            "training_start": str(train_df.index.min()),
            "training_end": str(train_df.index.max()),
            "dataset_start": str(hourly.index.min()),
            "dataset_end": str(hourly.index.max()),
            "holiday_lookup": {str(d.date()): int(v) for d, v in daily_holiday.items()},
            "known_weather_codes": sorted(int(x) for x in hourly["weather_code"].unique()),
            "known_season_codes": sorted(int(x) for x in hourly["season"].unique()),
        },
        ARTIFACT_PATH,
    )
    print(f"Saved model artifact to {ARTIFACT_PATH}")


if __name__ == "__main__":
    main()
