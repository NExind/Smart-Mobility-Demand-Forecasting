CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(254) NOT NULL,
  role ENUM('Admin', 'Operator', 'Rider') NOT NULL DEFAULT 'Rider',
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  INDEX idx_users_role_active_created (role, is_active, created_at DESC, id DESC),
  INDEX idx_users_name (name),
  CONSTRAINT chk_users_name_len CHECK (CHAR_LENGTH(TRIM(name)) >= 2),
  CONSTRAINT chk_users_is_active CHECK (is_active IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prediction_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(150) NOT NULL DEFAULT '',
  notes TEXT NOT NULL,
  target_date DATE NOT NULL,
  target_hour TINYINT UNSIGNED NOT NULL,
  temperature DECIMAL(6,2) NOT NULL,
  max_temperature DECIMAL(6,2) NOT NULL,
  min_temperature DECIMAL(6,2) NOT NULL,
  wind_speed DECIMAL(6,2) NOT NULL,
  precipitation DECIMAL(6,2) NOT NULL,
  humidity DECIMAL(5,2) NOT NULL,
  weather_code INT NOT NULL,
  sunshine DECIMAL(7,2) NOT NULL,
  season_code TINYINT NOT NULL,
  is_holiday TINYINT(1) NOT NULL,
  latitude DECIMAL(9,6) NULL,
  longitude DECIMAL(9,6) NULL,
  location_influences_model TINYINT(1) NOT NULL DEFAULT 0,
  predicted_hourly_trips DECIMAL(10,2) NOT NULL,
  demand_profile VARCHAR(64) NOT NULL,
  profile_average_demand DECIMAL(10,2) NULL,
  profile_description TEXT NULL,
  weekday_hour_baseline DECIMAL(10,2) NOT NULL,
  difference_from_baseline_pct DECIMAL(7,2) NOT NULL,
  recommendation VARCHAR(80) NOT NULL,
  estimated_concurrent_bicycles DECIMAL(10,2) NOT NULL,
  recommended_concurrent_capacity DECIMAL(10,2) NOT NULL,
  mean_trip_duration_minutes DECIMAL(7,2) NULL,
  safety_buffer_pct TINYINT UNSIGNED NULL,
  day_of_week TINYINT UNSIGNED NOT NULL,
  day_name VARCHAR(16) NOT NULL,
  is_weekend TINYINT(1) NOT NULL,
  station_allocation_method TEXT NULL,
  remaining_station_share_pct DECIMAL(6,2) NULL,
  remaining_station_pickups DECIMAL(10,2) NULL,
  warnings_json JSON NOT NULL,
  profile_statistics_json JSON NULL,
  training_period_json JSON NULL,
  ml_created_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (id),
  CONSTRAINT fk_prediction_user
    FOREIGN KEY (user_id) REFERENCES users(id)
    ON UPDATE CASCADE
    ON DELETE RESTRICT,
  INDEX idx_pred_created (created_at DESC, id DESC),
  INDEX idx_pred_user_created (user_id, created_at DESC, id DESC),
  INDEX idx_pred_target_date (target_date, created_at DESC),
  INDEX idx_pred_demand_profile (demand_profile),
  INDEX idx_pred_recommendation (recommendation),
  INDEX idx_pred_title (title),
  CONSTRAINT chk_pred_hour CHECK (target_hour BETWEEN 0 AND 23),
  CONSTRAINT chk_pred_humidity CHECK (humidity >= 0 AND humidity <= 100),
  CONSTRAINT chk_pred_wind CHECK (wind_speed >= 0),
  CONSTRAINT chk_pred_precip CHECK (precipitation >= 0),
  CONSTRAINT chk_pred_sunshine CHECK (sunshine >= 0),
  CONSTRAINT chk_pred_temp_order CHECK (min_temperature <= temperature AND temperature <= max_temperature),
  CONSTRAINT chk_pred_coords_pair CHECK (
    (latitude IS NULL AND longitude IS NULL)
    OR (latitude IS NOT NULL AND longitude IS NOT NULL)
  ),
  CONSTRAINT chk_pred_lat CHECK (latitude IS NULL OR (latitude >= -90 AND latitude <= 90)),
  CONSTRAINT chk_pred_lng CHECK (longitude IS NULL OR (longitude >= -180 AND longitude <= 180))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS prediction_station_allocations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  prediction_id BIGINT UNSIGNED NOT NULL,
  rank_order TINYINT UNSIGNED NOT NULL,
  station_id INT NOT NULL,
  station_name VARCHAR(150) NOT NULL,
  historical_share_pct DECIMAL(6,2) NOT NULL,
  expected_pickups DECIMAL(10,2) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_alloc_pred_rank (prediction_id, rank_order),
  INDEX idx_alloc_station (station_id),
  CONSTRAINT fk_alloc_prediction
    FOREIGN KEY (prediction_id) REFERENCES prediction_history(id)
    ON DELETE CASCADE
    ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
