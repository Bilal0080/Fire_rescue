-- Pakistan Fire Rescue (PFR) — Production PostgreSQL + PostGIS Schema
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE users (
  user_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('citizen', 'firefighter', 'station_dispatcher', 'national_admin')),
  station_id UUID,
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'ur')),
  account_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (account_status IN ('ACTIVE', 'SUSPENDED')),
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE geo_regions (
  geo_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  country TEXT NOT NULL DEFAULT 'Pakistan',
  province TEXT NOT NULL,
  division TEXT NOT NULL,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  center_point GEOGRAPHY(Point, 4326) NOT NULL
);

CREATE TABLE fire_stations (
  station_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_name TEXT NOT NULL,
  province TEXT NOT NULL,
  division TEXT NOT NULL,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  official_phone TEXT NOT NULL,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('VERIFIED', 'PENDING_VERIFICATION', 'SUSPENDED')),
  operational_status TEXT NOT NULL CHECK (operational_status IN ('OPERATIONAL', 'LIMITED', 'OFFLINE')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_fire_stations_location ON fire_stations USING GIST (location);

CREATE TABLE fire_engines (
  vehicle_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id UUID NOT NULL REFERENCES fire_stations(station_id),
  vehicle_number TEXT NOT NULL UNIQUE,
  engine_type TEXT NOT NULL,
  availability TEXT NOT NULL CHECK (availability IN ('AVAILABLE', 'DISPATCHED', 'MAINTENANCE', 'OFF_DUTY')),
  current_location GEOGRAPHY(Point, 4326),
  gps_authorized BOOLEAN NOT NULL DEFAULT FALSE,
  gps_updated_at TIMESTAMPTZ,
  assigned_incident_id UUID
);

CREATE INDEX idx_fire_engines_location ON fire_engines USING GIST (current_location);

CREATE TABLE incidents (
  incident_id TEXT PRIMARY KEY,
  reporter_id UUID REFERENCES users(user_id),
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  incident_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
  description TEXT NOT NULL DEFAULT '',
  affected_people INTEGER,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  address TEXT NOT NULL,
  province TEXT NOT NULL,
  district TEXT NOT NULL,
  city TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  incident_status TEXT NOT NULL CHECK (
    incident_status IN (
      'REPORT SUBMITTED', 'ALERT RECEIVED', 'DISPATCHER ACKNOWLEDGED',
      'FIRE STATION ASSIGNED', 'FIRE ENGINE DISPATCHED', 'TEAM ON THE WAY',
      'ARRIVED AT LOCATION', 'FIRE UNDER CONTROL', 'INCIDENT RESOLVED', 'CANCELLED'
    )
  ),
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  escalated_at TIMESTAMPTZ
);

CREATE INDEX idx_incidents_location ON incidents USING GIST (location);
CREATE INDEX idx_incidents_status ON incidents (incident_status, province, city);

CREATE TABLE dispatches (
  dispatch_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id TEXT NOT NULL REFERENCES incidents(incident_id),
  station_id UUID NOT NULL REFERENCES fire_stations(station_id),
  vehicle_id UUID REFERENCES fire_engines(vehicle_id),
  firefighter_id UUID REFERENCES users(user_id),
  dispatcher_id UUID REFERENCES users(user_id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged_at TIMESTAMPTZ,
  dispatched_at TIMESTAMPTZ,
  arrival_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  dispatch_status TEXT NOT NULL,
  rejection_reason TEXT,
  completion_notes TEXT
);

CREATE TABLE notifications (
  notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  incident_id TEXT NOT NULL REFERENCES incidents(incident_id),
  recipient_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  delivery_status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
  log_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  relevant_record TEXT NOT NULL,
  details TEXT NOT NULL
);

-- Geospatial nearest verified operational fire stations helper
CREATE OR REPLACE FUNCTION find_nearest_stations(inc_lat DOUBLE PRECISION, inc_lng DOUBLE PRECISION, max_results INTEGER DEFAULT 5)
RETURNS TABLE (station_id UUID, station_name TEXT, distance_meters DOUBLE PRECISION) AS $$
BEGIN
  RETURN QUERY
  SELECT fs.station_id,
         fs.station_name,
         ST_Distance(fs.location, ST_SetSRID(ST_MakePoint(inc_lng, inc_lat), 4326)::geography) AS distance_meters
  FROM fire_stations fs
  WHERE fs.verification_status = 'VERIFIED'
    AND fs.operational_status != 'OFFLINE'
  ORDER BY distance_meters ASC
  LIMIT max_results;
END;
$$ LANGUAGE plpgsql;
