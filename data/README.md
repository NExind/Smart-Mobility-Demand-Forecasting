# Dataset Directory

Place the Bergen Bysykkel raw dataset CSV at `data/a.csv` if you want to retrain `artifacts/bike_demand_model.pkl` (`python train_model.py`) or regenerate `artifacts/bergen_stations.json` (`python export_station_heatmap.py`).

Raw `*.csv` files are excluded from Git via `.gitignore`; pre-trained model and station artifacts live in `artifacts/`.
