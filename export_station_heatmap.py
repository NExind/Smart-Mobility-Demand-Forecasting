import json
from pathlib import Path
import pandas as pd

ROOT = Path(__file__).resolve().parent
DATASET_CANDIDATES = [
    ROOT / "data" / "a.csv",
    ROOT / "a.csv",
]
OUTPUT_PATH = ROOT / "artifacts" / "bergen_stations.json"
BIKE_TYPES = {"classic_bike", "electric_bike"}


def export_station_heatmap() -> dict:
    dataset_path = next((p for p in DATASET_CANDIDATES if p.exists()), None)
    if dataset_path is None:
        raise FileNotFoundError("Dataset CSV not found in data/a.csv or a.csv")

    df = pd.read_csv(
        dataset_path,
        usecols=[
            "start_time", "vehicle_type", "start_station_id",
            "start_station_name", "start_station_latitude", "start_station_longitude",
        ],
        low_memory=False,
    ).dropna(subset=["start_time", "vehicle_type"])

    df["hour_start"] = pd.to_datetime(df["start_time"]).dt.floor("h")
    hours = pd.date_range(df["hour_start"].min(), df["hour_start"].max(), freq="h")
    split_ts = hours[int(len(hours) * 0.8)]

    train = df[df["vehicle_type"].isin(BIKE_TYPES) & (df["hour_start"] < split_ts)].dropna(
        subset=["start_station_latitude", "start_station_longitude"]
    ).copy()
    train["dow"] = train["hour_start"].dt.dayofweek
    train["hour"] = train["hour_start"].dt.hour

    stations_df = (
        train.groupby("start_station_id")
        .agg(
            name=("start_station_name", lambda s: s.mode().iloc[0]),
            lat=("start_station_latitude", "median"),
            lng=("start_station_longitude", "median"),
            trips=("start_station_id", "size"),
        )
        .reset_index()
        .sort_values("trips", ascending=False)
    )

    total_trips = int(stations_df["trips"].sum())
    slot_shares = {}
    for (dow, hour), grp in train.groupby(["dow", "hour"]):
        counts = grp.groupby("start_station_id").size()
        slot_total = int(counts.sum())
        if slot_total > 0:
            slot_shares[f"{int(dow)}_{int(hour)}"] = {
                str(int(sid)): round(float(cnt) / slot_total, 6) for sid, cnt in counts.items()
            }

    min_lat, max_lat = round(float(stations_df["lat"].min()), 6), round(float(stations_df["lat"].max()), 6)
    min_lng, max_lng = round(float(stations_df["lng"].min()), 6), round(float(stations_df["lng"].max()), 6)

    payload = {
        "region": "Bergen, Norway",
        "stationCount": int(len(stations_df)),
        "totalTrainingTrips": total_trips,
        "bounds": {
            "minLat": min_lat,
            "maxLat": max_lat,
            "minLng": min_lng,
            "maxLng": max_lng,
            "paddedBounds": [
                [round(min_lat - 0.012, 6), round(min_lng - 0.024, 6)],
                [round(max_lat + 0.012, 6), round(max_lng + 0.024, 6)],
            ],
            "center": [round((min_lat + max_lat) / 2, 6), round((min_lng + max_lng) / 2, 6)],
        },
        "stations": [
            {
                "id": int(r.start_station_id),
                "name": str(r.name),
                "lat": round(float(r.lat), 6),
                "lng": round(float(r.lng), 6),
                "trips": int(r.trips),
                "globalShare": round(float(r.trips) / total_trips, 6),
            }
            for r in stations_df.itertuples()
        ],
        "slotShares": slot_shares,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    return payload


if __name__ == "__main__":
    result = export_station_heatmap()
    print(f"Exported {result['stationCount']} stations to {OUTPUT_PATH}")
