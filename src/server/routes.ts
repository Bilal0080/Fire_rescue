import crypto from 'node:crypto';
import express, { type Express } from 'express';
import {
  INCIDENT_STATUS_ORDER,
  INCIDENT_TYPES,
  type AuthUser,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintRecord,
  type ComplaintStatus,
  type DetectedHumanLife,
  type DispatchRecord,
  type DroneInstruction,
  type DroneStatus,
  type FireEngine,
  type FireStation,
  type HospitalRecord,
  type Incident,
  type IncidentMediaItem,
  type IncidentStatus,
  type IncidentType,
  type RescueDrone,
  type Severity,
  type UserRole,
} from '../types/pfr.ts';
import { analyzeEmergencyReport, runComplainantAgentTurn } from './ai.ts';
import {
  createRateLimiter,
  optionalAuth,
  requireAuth,
  signToken,
  writeAuditLog,
  type AuthenticatedRequest,
} from './auth.ts';
import { db, hashPassword, haversineKm, verifyPassword } from './db.ts';
import { dispatchIncidentNotifications, retryNotification, type BroadcastFn } from './notifications.ts';

function rowToIncident(row: Record<string, unknown>, includePii: boolean): Incident {
  let mediaItems: IncidentMediaItem[] = [];
  try {
    mediaItems = JSON.parse(String(row.media_json || '[]')) as IncidentMediaItem[];
  } catch {
    mediaItems = [];
  }

  return {
    incident_id: String(row.incident_id),
    reporter_id: includePii && row.reporter_id ? String(row.reporter_id) : null,
    is_anonymous: Boolean(row.is_anonymous),
    reporter_name: includePii && !row.is_anonymous && row.reporter_name ? String(row.reporter_name) : null,
    reporter_phone: includePii && !row.is_anonymous && row.reporter_phone ? String(row.reporter_phone) : null,
    incident_type: row.incident_type as IncidentType,
    severity: row.severity as Severity,
    description: String(row.description || ''),
    affected_people: row.affected_people !== null && row.affected_people !== undefined ? Number(row.affected_people) : null,
    media_items: mediaItems,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    address: String(row.address),
    province: String(row.province),
    district: String(row.district),
    city: String(row.city),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    incident_status: row.incident_status as IncidentStatus,
    cancellation_reason: row.cancellation_reason ? String(row.cancellation_reason) : null,
    escalated: Boolean(row.escalated),
    escalated_at: row.escalated_at ? String(row.escalated_at) : null,
    duplicate_of: row.duplicate_of ? String(row.duplicate_of) : null,
    ai_summary: row.ai_summary ? String(row.ai_summary) : null,
    is_demo: Boolean(row.is_demo),
    assigned_station_name: row.assigned_station_name ? String(row.assigned_station_name) : null,
    assigned_station_id: row.assigned_station_id ? String(row.assigned_station_id) : null,
    assigned_vehicle_id: row.assigned_vehicle_id ? String(row.assigned_vehicle_id) : null,
    assigned_vehicle_number: row.assigned_vehicle_number ? String(row.assigned_vehicle_number) : null,
    dispatch_status: row.dispatch_status ? String(row.dispatch_status) : null,
  };
}

function rowToStation(row: Record<string, unknown>, lat?: number, lng?: number): FireStation {
  const sLat = Number(row.latitude);
  const sLng = Number(row.longitude);
  return {
    station_id: String(row.station_id),
    station_name: String(row.station_name),
    province: row.province as FireStation['province'],
    division: String(row.division),
    district: String(row.district),
    city: String(row.city),
    address: String(row.address),
    latitude: sLat,
    longitude: sLng,
    official_phone: String(row.official_phone),
    verification_status: row.verification_status as FireStation['verification_status'],
    operational_status: row.operational_status as FireStation['operational_status'],
    is_demo: Boolean(row.is_demo),
    distance_km: lat !== undefined && lng !== undefined ? haversineKm(lat, lng, sLat, sLng) : undefined,
  };
}

function rowToEngine(row: Record<string, unknown>, allowLiveGps: boolean): FireEngine {
  const authorized = Boolean(row.gps_authorized);
  return {
    vehicle_id: String(row.vehicle_id),
    station_id: String(row.station_id),
    vehicle_number: String(row.vehicle_number),
    engine_type: String(row.engine_type),
    availability: row.availability as FireEngine['availability'],
    current_lat: allowLiveGps && authorized && row.current_lat !== null ? Number(row.current_lat) : null,
    current_lng: allowLiveGps && authorized && row.current_lng !== null ? Number(row.current_lng) : null,
    gps_authorized: authorized,
    gps_updated_at: row.gps_updated_at ? String(row.gps_updated_at) : null,
    assigned_incident_id: row.assigned_incident_id ? String(row.assigned_incident_id) : null,
    is_demo: Boolean(row.is_demo),
  };
}

function rowToDrone(row: Record<string, unknown>): RescueDrone {
  let detectedHumans: DetectedHumanLife[] = [];
  try {
    detectedHumans = JSON.parse(String(row.detected_humans_json || '[]')) as DetectedHumanLife[];
  } catch {
    detectedHumans = [];
  }
  return {
    drone_id: String(row.drone_id),
    station_id: String(row.station_id),
    callsign: String(row.callsign),
    drone_type: String(row.drone_type),
    status: row.status as DroneStatus,
    battery_pct: Number(row.battery_pct),
    suppressant_load_pct: Number(row.suppressant_load_pct),
    altitude_m: Number(row.altitude_m),
    current_lat: row.current_lat !== null && row.current_lat !== undefined ? Number(row.current_lat) : null,
    current_lng: row.current_lng !== null && row.current_lng !== undefined ? Number(row.current_lng) : null,
    assigned_incident_id: row.assigned_incident_id ? String(row.assigned_incident_id) : null,
    current_instruction: row.current_instruction ? (row.current_instruction as DroneInstruction) : null,
    instruction_note: row.instruction_note ? String(row.instruction_note) : null,
    detected_humans: detectedHumans,
    lives_saved_count: Number(row.lives_saved_count || 0),
    fire_intensity_pct: Number(row.fire_intensity_pct || 0),
    is_demo: Boolean(row.is_demo),
    updated_at: String(row.updated_at),
  };
}

function rowToComplaint(row: Record<string, unknown>, includePii: boolean): ComplaintRecord {
  const anon = Boolean(row.is_anonymous);
  return {
    complaint_id: String(row.complaint_id),
    incident_id: row.incident_id ? String(row.incident_id) : null,
    complainant_name: includePii && !anon && row.complainant_name ? String(row.complainant_name) : null,
    complainant_phone: includePii && !anon && row.complainant_phone ? String(row.complainant_phone) : null,
    is_anonymous: anon,
    city: String(row.city),
    province: String(row.province),
    category: row.category as ComplaintCategory,
    priority: row.priority as ComplaintPriority,
    subject: String(row.subject),
    description: String(row.description),
    status: row.status as ComplaintStatus,
    resolution_notes: row.resolution_notes ? String(row.resolution_notes) : null,
    ai_triage_summary: row.ai_triage_summary ? String(row.ai_triage_summary) : null,
    assigned_station_id: row.assigned_station_id ? String(row.assigned_station_id) : null,
    assigned_station_name: row.assigned_station_name ? String(row.assigned_station_name) : null,
    is_demo: Boolean(row.is_demo),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function nextComplaintId(): string {
  const year = new Date().getFullYear();
  const rows = db.prepare('SELECT complaint_id FROM complaints').all() as Array<{ complaint_id: string }>;
  let maxSeq = 0;
  for (const r of rows) {
    const match = r.complaint_id.match(/CMP-\d{4}-(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `CMP-${year}-${String(maxSeq + 1).padStart(6, '0')}`;
}

function nextIncidentId(): string {
  const year = new Date().getFullYear();
  const rows = db.prepare('SELECT incident_id FROM incidents').all() as Array<{ incident_id: string }>;
  let maxSeq = 0;
  for (const r of rows) {
    const match = r.incident_id.match(/PFR-\d{4}-(\d+)/);
    if (match) {
      const n = Number(match[1]);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `PFR-${year}-${String(maxSeq + 1).padStart(6, '0')}`;
}

export function getIncidentWithDispatch(incidentId: string, includePii: boolean): Incident | null {
  const row = db
    .prepare(
      `SELECT i.*, d.station_id AS assigned_station_id, fs.station_name AS assigned_station_name,
              d.vehicle_id AS assigned_vehicle_id, fe.vehicle_number AS assigned_vehicle_number,
              d.dispatch_status AS dispatch_status
       FROM incidents i
       LEFT JOIN dispatches d ON d.incident_id = i.incident_id AND d.dispatch_status != 'REJECTED'
       LEFT JOIN fire_stations fs ON fs.station_id = d.station_id
       LEFT JOIN fire_engines fe ON fe.vehicle_id = d.vehicle_id
       WHERE i.incident_id = ?
       ORDER BY d.assigned_at DESC
       LIMIT 1`
    )
    .get(incidentId) as Record<string, unknown> | undefined;

  if (!row) return null;
  return rowToIncident(row, includePii);
}

export function registerApiRoutes(app: Express, broadcast: BroadcastFn, getWsCount: () => number): void {
  const sosLimiter = createRateLimiter('sos', 15, 60 * 1000);
  const authLimiter = createRateLimiter('auth', 30, 60 * 1000);
  const aiLimiter = createRateLimiter('ai', 20, 60 * 1000);

  // Health & operational availability monitor
  app.get('/api/health', (_req, res) => {
    try {
      const row = db.prepare('SELECT COUNT(*) as c FROM fire_stations').get() as { c: number };
      const geminiConfigured = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
      res.json({
        status: 'OPERATIONAL',
        database: 'CONNECTED',
        stations_indexed: row.c,
        websocket_clients: getWsCount(),
        ai_assistant_available: geminiConfigured,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      res.status(503).json({
        status: 'DEGRADED',
        error: err instanceof Error ? err.message : 'Database unavailable',
      });
    }
  });

  // Auth status (check if non-demo national admin password has been claimed)
  app.get('/api/auth/status', (_req, res) => {
    const customAdmin = db
      .prepare("SELECT user_id FROM users WHERE role = 'national_admin' AND is_demo = 0 LIMIT 1")
      .get();
    res.json({
      has_claimed_admin: Boolean(customAdmin) || Boolean(process.env.ADMIN_PASSCODE),
      sandbox_demo_enabled: true,
    });
  });

  // First-run National Admin claim (when no custom admin exists yet)
  app.post('/api/auth/admin-bootstrap', authLimiter, (req, res) => {
    const { name, email, password, phone } = req.body as {
      name?: string;
      email?: string;
      password?: string;
      phone?: string;
    };
    const existing = db
      .prepare("SELECT user_id FROM users WHERE role = 'national_admin' AND is_demo = 0 LIMIT 1")
      .get();
    if (existing) {
      return res.status(409).json({ error: 'National Admin account has already been claimed.' });
    }
    if (!email || !password || password.length < 8) {
      return res.status(400).json({ error: 'Valid email and password (minimum 8 characters) are required.' });
    }
    const userId = `USR-ADM-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const mfaCode = String(crypto.randomInt(100000, 999999));
    db.prepare(
      'INSERT INTO users (user_id, name, phone, email, password_hash, role, station_id, preferred_language, account_status, mfa_enabled, mfa_code, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, ?)'
    ).run(
      userId,
      (name || 'National Administrator').trim(),
      (phone || 'Not provided').trim(),
      email.trim().toLowerCase(),
      hashPassword(password),
      'national_admin',
      null,
      'en',
      'ACTIVE',
      mfaCode,
      new Date().toISOString()
    );

    const user: AuthUser = {
      user_id: userId,
      name: (name || 'National Administrator').trim(),
      phone: (phone || 'Not provided').trim(),
      email: email.trim().toLowerCase(),
      role: 'national_admin',
      station_id: null,
      preferred_language: 'en',
      account_status: 'ACTIVE',
      mfa_enabled: true,
      is_demo: false,
    };
    writeAuditLog(userId, 'national_admin', 'ADMIN_BOOTSTRAP_CLAIMED', userId, 'Initial non-demo national admin created');
    return res.status(201).json({
      token: signToken(user),
      user,
      initial_mfa_code: mfaCode,
    });
  });

  // Standard credential login (with MFA verification for national_admin)
  app.post('/api/auth/login', authLimiter, (req, res) => {
    const { email, password, mfa_code } = req.body as {
      email?: string;
      password?: string;
      mfa_code?: string;
    };
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const row = db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;

    if (!row || !verifyPassword(password, String(row.password_hash))) {
      return res.status(401).json({ error: 'Invalid credentials.' });
    }
    if (row.account_status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account is suspended. Contact National Admin.' });
    }
    if (Boolean(row.mfa_enabled)) {
      if (!mfa_code) {
        return res.status(202).json({
          mfa_required: true,
          message: row.is_demo
            ? 'MFA required for National Admin (Demo sandbox MFA code: 112200).'
            : 'Enter your 6-digit MFA verification code.',
        });
      }
      if (mfa_code.trim() !== String(row.mfa_code || '')) {
        return res.status(401).json({ error: 'Invalid MFA verification code.' });
      }
    }

    const user: AuthUser = {
      user_id: String(row.user_id),
      name: String(row.name),
      phone: String(row.phone),
      email: String(row.email),
      role: row.role as UserRole,
      station_id: row.station_id ? String(row.station_id) : null,
      preferred_language: (row.preferred_language as 'en' | 'ur') || 'en',
      account_status: 'ACTIVE',
      mfa_enabled: Boolean(row.mfa_enabled),
      is_demo: Boolean(row.is_demo),
    };
    writeAuditLog(user.user_id, user.role, 'USER_LOGIN', user.user_id, `Authenticated via password${user.mfa_enabled ? '+MFA' : ''}`);
    return res.json({ token: signToken(user), user });
  });

  // Explicitly labeled sandbox demo role switcher (only works for is_demo = 1 accounts)
  app.post('/api/auth/demo-login', authLimiter, (req, res) => {
    const { role, mfa_code } = req.body as { role?: UserRole; mfa_code?: string };
    if (!role) {
      return res.status(400).json({ error: 'Role is required.' });
    }
    const row = db
      .prepare('SELECT * FROM users WHERE role = ? AND is_demo = 1 ORDER BY created_at ASC LIMIT 1')
      .get(role) as Record<string, unknown> | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Demo sandbox account not found for role.' });
    }
    if (role === 'national_admin' && mfa_code !== String(row.mfa_code || '112200')) {
      return res.status(202).json({
        mfa_required: true,
        sandbox_hint: '112200',
        message: 'National Admin requires MFA verification. Enter sandbox code 112200.',
      });
    }
    const user: AuthUser = {
      user_id: String(row.user_id),
      name: String(row.name),
      phone: String(row.phone),
      email: String(row.email),
      role: row.role as UserRole,
      station_id: row.station_id ? String(row.station_id) : null,
      preferred_language: (row.preferred_language as 'en' | 'ur') || 'en',
      account_status: 'ACTIVE',
      mfa_enabled: Boolean(row.mfa_enabled),
      is_demo: true,
    };
    writeAuditLog(user.user_id, user.role, 'DEMO_SANDBOX_SWITCH', user.user_id, `Switched into fictional demo role: ${role}`);
    return res.json({ token: signToken(user), user });
  });

  // Register citizen account
  app.post('/api/auth/register', authLimiter, (req, res) => {
    const { name, phone, email, password, preferred_language } = req.body as {
      name?: string;
      phone?: string;
      email?: string;
      password?: string;
      preferred_language?: 'en' | 'ur';
    };
    if (!name || !email || !password || password.length < 6) {
      return res.status(400).json({ error: 'Name, email, and password (min 6 chars) are required.' });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const exists = db.prepare('SELECT user_id FROM users WHERE email = ?').get(normalizedEmail);
    if (exists) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }
    const userId = `USR-CIT-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    db.prepare(
      'INSERT INTO users (user_id, name, phone, email, password_hash, role, station_id, preferred_language, account_status, mfa_enabled, mfa_code, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, ?)'
    ).run(
      userId,
      name.trim(),
      (phone || 'Not provided').trim(),
      normalizedEmail,
      hashPassword(password),
      'citizen',
      null,
      preferred_language === 'ur' ? 'ur' : 'en',
      'ACTIVE',
      new Date().toISOString()
    );
    const user: AuthUser = {
      user_id: userId,
      name: name.trim(),
      phone: (phone || 'Not provided').trim(),
      email: normalizedEmail,
      role: 'citizen',
      station_id: null,
      preferred_language: preferred_language === 'ur' ? 'ur' : 'en',
      account_status: 'ACTIVE',
      mfa_enabled: false,
      is_demo: false,
    };
    return res.status(201).json({ token: signToken(user), user });
  });

  app.get('/api/auth/me', requireAuth(), (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // Geographical Hierarchy
  app.get('/api/geo', (_req, res) => {
    const rows = db.prepare('SELECT * FROM geo_regions ORDER BY province, division, district, city').all();
    res.json({ regions: rows });
  });

  app.post('/api/geo', requireAuth(['national_admin']), (req: AuthenticatedRequest, res) => {
    const { province, division, district, city, latitude, longitude } = req.body as {
      province?: string;
      division?: string;
      district?: string;
      city?: string;
      latitude?: number;
      longitude?: number;
    };
    if (!province || !division || !district || !city || typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ error: 'Province, division, district, city, and numeric coordinates are required.' });
    }
    const geoId = `GEO-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    db.prepare(
      'INSERT INTO geo_regions (geo_id, country, province, division, district, city, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(geoId, 'Pakistan', province, division, district, city, latitude, longitude);
    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'GEO_REGION_ADDED', geoId, `${city}, ${district}, ${province}`);
    res.status(201).json({ geo_id: geoId, country: 'Pakistan', province, division, district, city, latitude, longitude });
  });

  // Fire Stations (with optional nearest distance sorting)
  app.get('/api/stations', (req, res) => {
    const lat = req.query.lat ? Number(req.query.lat) : undefined;
    const lng = req.query.lng ? Number(req.query.lng) : undefined;
    const province = req.query.province ? String(req.query.province) : undefined;
    const city = req.query.city ? String(req.query.city) : undefined;

    let sql = 'SELECT * FROM fire_stations WHERE 1=1';
    const params: unknown[] = [];
    if (province) {
      sql += ' AND province = ?';
      params.push(province);
    }
    if (city) {
      sql += ' AND LOWER(city) LIKE ?';
      params.push(`%${city.toLowerCase()}%`);
    }

    const rows = db.prepare(sql).all(...params);
    const stations = rows.map((r) => rowToStation(r, lat, lng));
    if (lat !== undefined && lng !== undefined) {
      stations.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
    }
    res.json({ stations });
  });

  app.post('/api/stations', requireAuth(['national_admin']), (req: AuthenticatedRequest, res) => {
    const {
      station_name,
      province,
      division,
      district,
      city,
      address,
      latitude,
      longitude,
      official_phone,
      verification_status,
      operational_status,
    } = req.body as Partial<FireStation>;

    if (!station_name || !province || !district || !city || !address || typeof latitude !== 'number' || typeof longitude !== 'number') {
      return res.status(400).json({ error: 'Station name, location hierarchy, address, and coordinates are required.' });
    }

    const stationId = `STN-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    const now = new Date().toISOString();
    const verStatus = verification_status || 'PENDING_VERIFICATION';
    const opStatus = operational_status || 'OPERATIONAL';

    db.prepare(
      'INSERT INTO fire_stations (station_id, station_name, province, division, district, city, address, latitude, longitude, official_phone, verification_status, operational_status, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
    ).run(
      stationId,
      station_name.trim(),
      province,
      (division || district).trim(),
      district.trim(),
      city.trim(),
      address.trim(),
      latitude,
      longitude,
      (official_phone || 'Unverified').trim(),
      verStatus,
      opStatus,
      now
    );

    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'STATION_REGISTERED', stationId, `${station_name} (${city})`);
    const created = db.prepare('SELECT * FROM fire_stations WHERE station_id = ?').get(stationId)!;
    broadcast('station:updated', rowToStation(created));
    res.status(201).json({ station: rowToStation(created) });
  });

  app.patch('/api/stations/:id', requireAuth(['national_admin', 'station_dispatcher']), (req: AuthenticatedRequest, res) => {
    const stationId = req.params.id;
    const existing = db.prepare('SELECT * FROM fire_stations WHERE station_id = ?').get(stationId);
    if (!existing) return res.status(404).json({ error: 'Fire station not found.' });

    const { verification_status, operational_status, official_phone } = req.body as Partial<FireStation>;
    if (verification_status && req.authUser!.role !== 'national_admin') {
      return res.status(403).json({ error: 'Only National Admin can change station verification status.' });
    }

    db.prepare(
      'UPDATE fire_stations SET verification_status = COALESCE(?, verification_status), operational_status = COALESCE(?, operational_status), official_phone = COALESCE(?, official_phone) WHERE station_id = ?'
    ).run(verification_status || null, operational_status || null, official_phone || null, stationId);

    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'STATION_UPDATED', stationId, JSON.stringify(req.body));
    const updated = db.prepare('SELECT * FROM fire_stations WHERE station_id = ?').get(stationId)!;
    broadcast('station:updated', rowToStation(updated));
    res.json({ station: rowToStation(updated) });
  });

  // Hospitals (Citizen Safety Reference)
  app.get('/api/hospitals', (req, res) => {
    const lat = req.query.lat ? Number(req.query.lat) : undefined;
    const lng = req.query.lng ? Number(req.query.lng) : undefined;
    const rows = db.prepare('SELECT * FROM hospitals').all();
    const hospitals: HospitalRecord[] = rows.map((r) => ({
      hospital_id: String(r.hospital_id),
      name: String(r.name),
      city: String(r.city),
      province: String(r.province),
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      emergency_note: String(r.emergency_note),
      is_demo: Boolean(r.is_demo),
      distance_km: lat !== undefined && lng !== undefined ? haversineKm(lat, lng, Number(r.latitude), Number(r.longitude)) : undefined,
    }));
    if (lat !== undefined && lng !== undefined) {
      hospitals.sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999));
    }
    res.json({ hospitals });
  });

  // Fire Engines (GPS coordinates gated to authorized operational accounts or active tracked incident)
  app.get('/api/engines', optionalAuth, (req: AuthenticatedRequest, res) => {
    const stationId = req.query.station_id ? String(req.query.station_id) : undefined;
    const incidentId = req.query.incident_id ? String(req.query.incident_id) : undefined;
    const role = req.authUser?.role;
    const isOperational = role === 'firefighter' || role === 'station_dispatcher' || role === 'national_admin';

    let sql = 'SELECT * FROM fire_engines WHERE 1=1';
    const params: unknown[] = [];
    if (stationId) {
      sql += ' AND station_id = ?';
      params.push(stationId);
    }
    if (incidentId) {
      sql += ' AND assigned_incident_id = ?';
      params.push(incidentId);
    }

    const rows = db.prepare(sql).all(...params);
    const engines = rows.map((r) => {
      const allowGps = isOperational || (Boolean(incidentId) && String(r.assigned_incident_id) === incidentId);
      return rowToEngine(r, allowGps);
    });
    res.json({ engines });
  });

  app.post('/api/engines', requireAuth(['national_admin', 'station_dispatcher']), (req: AuthenticatedRequest, res) => {
    const { station_id, vehicle_number, engine_type } = req.body as {
      station_id?: string;
      vehicle_number?: string;
      engine_type?: string;
    };
    if (!station_id || !vehicle_number || !engine_type) {
      return res.status(400).json({ error: 'Station ID, vehicle number, and engine type are required.' });
    }
    const vehicleId = `ENG-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
    db.prepare(
      'INSERT INTO fire_engines (vehicle_id, station_id, vehicle_number, engine_type, availability, current_lat, current_lng, gps_authorized, gps_updated_at, assigned_incident_id, is_demo) VALUES (?, ?, ?, ?, ?, NULL, NULL, 0, NULL, NULL, 0)'
    ).run(vehicleId, station_id, vehicle_number.trim(), engine_type.trim(), 'AVAILABLE');

    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'ENGINE_REGISTERED', vehicleId, `${vehicle_number} at ${station_id}`);
    const row = db.prepare('SELECT * FROM fire_engines WHERE vehicle_id = ?').get(vehicleId)!;
    res.status(201).json({ engine: rowToEngine(row, true) });
  });

  app.patch('/api/engines/:id', requireAuth(['firefighter', 'station_dispatcher', 'national_admin']), (req: AuthenticatedRequest, res) => {
    const vehicleId = req.params.id;
    const existing = db.prepare('SELECT * FROM fire_engines WHERE vehicle_id = ?').get(vehicleId);
    if (!existing) return res.status(404).json({ error: 'Fire engine not found.' });

    const { availability, gps_authorized, current_lat, current_lng } = req.body as {
      availability?: FireEngine['availability'];
      gps_authorized?: boolean;
      current_lat?: number | null;
      current_lng?: number | null;
    };

    const nextAuth = gps_authorized !== undefined ? (gps_authorized ? 1 : 0) : Number(existing.gps_authorized);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE fire_engines
       SET availability = COALESCE(?, availability),
           gps_authorized = ?,
           current_lat = CASE WHEN ? = 1 AND ? IS NOT NULL THEN ? WHEN ? = 0 THEN NULL ELSE current_lat END,
           current_lng = CASE WHEN ? = 1 AND ? IS NOT NULL THEN ? WHEN ? = 0 THEN NULL ELSE current_lng END,
           gps_updated_at = CASE WHEN ? = 1 AND ? IS NOT NULL THEN ? ELSE gps_updated_at END
       WHERE vehicle_id = ?`
    ).run(
      availability || null,
      nextAuth,
      nextAuth,
      current_lat ?? null,
      current_lat ?? null,
      nextAuth,
      nextAuth,
      current_lng ?? null,
      current_lng ?? null,
      nextAuth,
      nextAuth,
      current_lat ?? null,
      now,
      vehicleId
    );

    const updated = rowToEngine(db.prepare('SELECT * FROM fire_engines WHERE vehicle_id = ?').get(vehicleId)!, true);
    broadcast('vehicle:location', updated);
    res.json({ engine: updated });
  });

  // Incidents list (masks PII for unauthenticated/public callers)
  app.get('/api/incidents', optionalAuth, (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role;
    const includePii = role === 'firefighter' || role === 'station_dispatcher' || role === 'national_admin';

    const province = req.query.province ? String(req.query.province) : undefined;
    const city = req.query.city ? String(req.query.city) : undefined;
    const severity = req.query.severity ? String(req.query.severity) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : undefined;

    let sql = `
      SELECT i.*, d.station_id AS assigned_station_id, fs.station_name AS assigned_station_name,
             d.vehicle_id AS assigned_vehicle_id, fe.vehicle_number AS assigned_vehicle_number,
             d.dispatch_status AS dispatch_status
      FROM incidents i
      LEFT JOIN dispatches d ON d.dispatch_id = (
        SELECT d2.dispatch_id FROM dispatches d2
        WHERE d2.incident_id = i.incident_id AND d2.dispatch_status != 'REJECTED'
        ORDER BY d2.assigned_at DESC LIMIT 1
      )
      LEFT JOIN fire_stations fs ON fs.station_id = d.station_id
      LEFT JOIN fire_engines fe ON fe.vehicle_id = d.vehicle_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (province) {
      sql += ' AND i.province = ?';
      params.push(province);
    }
    if (city) {
      sql += ' AND LOWER(i.city) LIKE ?';
      params.push(`%${city.toLowerCase()}%`);
    }
    if (severity) {
      sql += ' AND i.severity = ?';
      params.push(severity);
    }
    if (status) {
      sql += ' AND i.incident_status = ?';
      params.push(status);
    }
    sql += ' ORDER BY i.created_at DESC';

    const rows = db.prepare(sql).all(...params);
    let incidents = rows.map((r) => rowToIncident(r, includePii));
    if (search) {
      incidents = incidents.filter(
        (inc) =>
          inc.incident_id.toLowerCase().includes(search) ||
          inc.address.toLowerCase().includes(search) ||
          inc.city.toLowerCase().includes(search) ||
          inc.incident_type.toLowerCase().includes(search) ||
          inc.description.toLowerCase().includes(search)
      );
    }
    res.json({ incidents });
  });

  app.get('/api/incidents/:id', optionalAuth, (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role;
    const includePii = role === 'firefighter' || role === 'station_dispatcher' || role === 'national_admin';
    const inc = getIncidentWithDispatch(req.params.id, includePii);
    if (!inc) return res.status(404).json({ error: 'Incident not found.' });

    const dispatches = db
      .prepare(
        `SELECT d.*, fs.station_name, fe.vehicle_number, u.name AS firefighter_name
         FROM dispatches d
         LEFT JOIN fire_stations fs ON fs.station_id = d.station_id
         LEFT JOIN fire_engines fe ON fe.vehicle_id = d.vehicle_id
         LEFT JOIN users u ON u.user_id = d.firefighter_id
         WHERE d.incident_id = ?
         ORDER BY d.assigned_at DESC`
      )
      .all(req.params.id);

    res.json({ incident: inc, dispatches });
  });

  // One-Click Citizen SOS Incident Submission
  app.post('/api/incidents', sosLimiter, optionalAuth, async (req: AuthenticatedRequest, res) => {
    const {
      incident_type,
      severity,
      description,
      affected_people,
      media_items,
      latitude,
      longitude,
      address,
      province,
      district,
      city,
      is_anonymous,
      reporter_name,
      reporter_phone,
      ai_summary,
    } = req.body as {
      incident_type?: IncidentType;
      severity?: Severity;
      description?: string;
      affected_people?: number | null;
      media_items?: IncidentMediaItem[];
      latitude?: number;
      longitude?: number;
      address?: string;
      province?: string;
      district?: string;
      city?: string;
      is_anonymous?: boolean;
      reporter_name?: string;
      reporter_phone?: string;
      ai_summary?: string | null;
    };

    if (typeof latitude !== 'number' || typeof longitude !== 'number' || Number.isNaN(latitude) || Number.isNaN(longitude)) {
      return res.status(400).json({ error: 'Valid GPS coordinates or map location selection are required.' });
    }

    const validType: IncidentType = INCIDENT_TYPES.includes(incident_type as IncidentType)
      ? (incident_type as IncidentType)
      : 'Other emergency';
    const validSeverity: Severity =
      severity === 'LOW' || severity === 'MEDIUM' || severity === 'HIGH' || severity === 'CRITICAL'
        ? severity
        : 'HIGH';

    // Validate media uploads safely (limit count and size)
    const safeMedia = Array.isArray(media_items)
      ? media_items
          .slice(0, 3)
          .filter(
            (m) =>
              m &&
              typeof m.dataUrl === 'string' &&
              (m.dataUrl.startsWith('data:image/') || m.dataUrl.startsWith('data:video/')) &&
              m.dataUrl.length <= 2_500_000
          )
      : [];

    // Check for potential nearby duplicate within 0.5km in last 30 mins
    const recentRows = db
      .prepare(
        "SELECT * FROM incidents WHERE incident_status NOT IN ('INCIDENT RESOLVED', 'CANCELLED') AND created_at >= ?"
      )
      .all(new Date(Date.now() - 30 * 60 * 1000).toISOString());

    let duplicateOf: string | null = null;
    for (const r of recentRows) {
      const dist = haversineKm(latitude, longitude, Number(r.latitude), Number(r.longitude));
      if (dist <= 0.5) {
        duplicateOf = String(r.incident_id);
        break;
      }
    }

    // Identify nearest registered operational fire stations
    const stationRows = db
      .prepare("SELECT * FROM fire_stations WHERE operational_status != 'OFFLINE'")
      .all();
    const nearestStations = stationRows
      .map((r) => rowToStation(r, latitude, longitude))
      .sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999))
      .slice(0, 3);

    const incidentId = nextIncidentId();
    const now = new Date().toISOString();
    const anon = Boolean(is_anonymous);
    const initialStatus: IncidentStatus = 'ALERT RECEIVED';

    db.prepare(
      `INSERT INTO incidents (
        incident_id, reporter_id, is_anonymous, reporter_name, reporter_phone,
        incident_type, severity, description, affected_people, media_json,
        latitude, longitude, address, province, district, city,
        created_at, updated_at, incident_status, cancellation_reason,
        escalated, escalated_at, duplicate_of, ai_summary, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, NULL, ?, ?, 0)`
    ).run(
      incidentId,
      anon ? null : req.authUser?.user_id || null,
      anon ? 1 : 0,
      anon ? null : (reporter_name || req.authUser?.name || '').trim() || null,
      anon ? null : (reporter_phone || req.authUser?.phone || '').trim() || null,
      validType,
      validSeverity,
      (description || '').trim(),
      typeof affected_people === 'number' && affected_people >= 0 ? affected_people : null,
      JSON.stringify(safeMedia),
      latitude,
      longitude,
      (address || `GPS ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`).trim(),
      (province || nearestStations[0]?.province || 'Islamabad Capital Territory').trim(),
      (district || nearestStations[0]?.district || 'Islamabad').trim(),
      (city || nearestStations[0]?.city || 'Islamabad').trim(),
      now,
      now,
      initialStatus,
      duplicateOf,
      ai_summary || null
    );

    const createdIncident = getIncidentWithDispatch(incidentId, true)!;
    const notifications = await dispatchIncidentNotifications(createdIncident, nearestStations, broadcast);
    writeAuditLog(
      anon ? 'ANONYMOUS_CITIZEN' : req.authUser?.user_id || 'CITIZEN_GUEST',
      anon ? 'citizen_anonymous' : req.authUser?.role || 'citizen',
      'SOS_REPORT_SUBMITTED',
      incidentId,
      `Alert received by app backend (${validType}, ${validSeverity}). Nearest station candidates notified: ${nearestStations.map((s) => s.station_id).join(', ')}`
    );

    const publicIncident = getIncidentWithDispatch(incidentId, false)!;
    broadcast('incident:created', publicIncident);

    res.status(201).json({
      incident: createdIncident,
      nearest_stations: nearestStations,
      notifications_queued: notifications.length,
      possible_duplicate_of: duplicateOf,
      truthful_notice:
        'Your emergency alert has been received by the Pakistan Fire Rescue app dispatch platform. Wait for dispatcher acknowledgment and fire station assignment, or call 1122 / 16 directly if immediate voice contact is needed.',
    });
  });

  // Citizen cancel / report accidental alert
  app.post('/api/incidents/:id/cancel', optionalAuth, (req: AuthenticatedRequest, res) => {
    const incidentId = req.params.id;
    const existing = getIncidentWithDispatch(incidentId, true);
    if (!existing) return res.status(404).json({ error: 'Incident not found.' });

    if (existing.incident_status === 'INCIDENT RESOLVED' || existing.incident_status === 'CANCELLED') {
      return res.status(400).json({ error: 'Incident is already closed.' });
    }

    const { reason } = req.body as { reason?: string };
    const now = new Date().toISOString();

    db.prepare('UPDATE incidents SET incident_status = ?, cancellation_reason = ?, updated_at = ? WHERE incident_id = ?').run(
      'CANCELLED',
      (reason || 'Accidental alert reported by citizen').trim(),
      now,
      incidentId
    );

    // Release any assigned vehicle back to AVAILABLE
    db.prepare(
      "UPDATE fire_engines SET availability = 'AVAILABLE', assigned_incident_id = NULL WHERE assigned_incident_id = ?"
    ).run(incidentId);

    writeAuditLog(
      req.authUser?.user_id || 'CITIZEN_REPORTER',
      req.authUser?.role || 'citizen',
      'INCIDENT_CANCELLED',
      incidentId,
      reason || 'Accidental alert cancelled'
    );

    const updated = getIncidentWithDispatch(incidentId, false)!;
    broadcast('incident:updated', updated);
    res.json({ incident: updated });
  });

  // Dispatcher Acknowledge
  app.post(
    '/api/incidents/:id/acknowledge',
    requireAuth(['station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const incidentId = req.params.id;
      const existing = getIncidentWithDispatch(incidentId, true);
      if (!existing) return res.status(404).json({ error: 'Incident not found.' });

      const now = new Date().toISOString();
      db.prepare('UPDATE incidents SET incident_status = ?, updated_at = ? WHERE incident_id = ?').run(
        'DISPATCHER ACKNOWLEDGED',
        now,
        incidentId
      );

      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'INCIDENT_ACKNOWLEDGED',
        incidentId,
        'Dispatcher formally acknowledged incoming alert'
      );

      const updated = getIncidentWithDispatch(incidentId, true)!;
      broadcast('incident:updated', getIncidentWithDispatch(incidentId, false));
      res.json({ incident: updated });
    }
  );

  // Assign Station, Engine & Firefighter Team
  app.post(
    '/api/incidents/:id/assign',
    requireAuth(['station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const incidentId = req.params.id;
      const { station_id, vehicle_id, firefighter_id } = req.body as {
        station_id?: string;
        vehicle_id?: string;
        firefighter_id?: string;
      };
      if (!station_id) {
        return res.status(400).json({ error: 'Fire station ID is required.' });
      }
      const existing = getIncidentWithDispatch(incidentId, true);
      if (!existing) return res.status(404).json({ error: 'Incident not found.' });

      const station = db.prepare('SELECT * FROM fire_stations WHERE station_id = ?').get(station_id);
      if (!station) return res.status(404).json({ error: 'Selected fire station not found.' });

      const now = new Date().toISOString();
      const dispatchId = `DSP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
      const nextIncidentStatus: IncidentStatus = vehicle_id ? 'FIRE ENGINE DISPATCHED' : 'FIRE STATION ASSIGNED';
      const nextDispatchStatus = vehicle_id ? 'DISPATCHED' : 'ASSIGNED';

      db.prepare(
        `INSERT INTO dispatches (dispatch_id, incident_id, station_id, vehicle_id, firefighter_id, dispatcher_id, assigned_at, acknowledged_at, dispatched_at, dispatch_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        dispatchId,
        incidentId,
        station_id,
        vehicle_id || null,
        firefighter_id || null,
        req.authUser!.user_id,
        now,
        now,
        vehicle_id ? now : null,
        nextDispatchStatus
      );

      if (vehicle_id) {
        db.prepare(
          "UPDATE fire_engines SET availability = 'DISPATCHED', assigned_incident_id = ? WHERE vehicle_id = ?"
        ).run(incidentId, vehicle_id);
      }

      db.prepare('UPDATE incidents SET incident_status = ?, updated_at = ? WHERE incident_id = ?').run(
        nextIncidentStatus,
        now,
        incidentId
      );

      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'STATION_AND_ENGINE_ASSIGNED',
        incidentId,
        `Station: ${station_id}, Vehicle: ${vehicle_id || 'Pending'}, Responder: ${firefighter_id || 'Unassigned'}`
      );

      const updated = getIncidentWithDispatch(incidentId, true)!;
      broadcast('incident:updated', getIncidentWithDispatch(incidentId, false));
      broadcast('dispatch:updated', { dispatch_id: dispatchId, incident_id: incidentId, station_id, vehicle_id });
      res.json({ incident: updated, dispatch_id: dispatchId });
    }
  );

  // Escalate incident to additional stations / central dispatch
  app.post(
    '/api/incidents/:id/escalate',
    requireAuth(['station_dispatcher', 'national_admin']),
    async (req: AuthenticatedRequest, res) => {
      const incidentId = req.params.id;
      const existing = getIncidentWithDispatch(incidentId, true);
      if (!existing) return res.status(404).json({ error: 'Incident not found.' });

      const now = new Date().toISOString();
      db.prepare('UPDATE incidents SET escalated = 1, escalated_at = ?, updated_at = ? WHERE incident_id = ?').run(
        now,
        now,
        incidentId
      );

      const backupStations = db
        .prepare("SELECT * FROM fire_stations WHERE operational_status != 'OFFLINE'")
        .all()
        .map((r) => rowToStation(r, existing.latitude, existing.longitude))
        .sort((a, b) => (a.distance_km ?? 9999) - (b.distance_km ?? 9999))
        .slice(1, 4);

      await dispatchIncidentNotifications(existing, backupStations, broadcast);
      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'INCIDENT_ESCALATED',
        incidentId,
        `Escalated to central dispatch & neighboring stations: ${backupStations.map((s) => s.station_id).join(', ')}`
      );

      const updated = getIncidentWithDispatch(incidentId, true)!;
      broadcast('incident:updated', getIncidentWithDispatch(incidentId, false));
      res.json({ incident: updated });
    }
  );

  // Firefighter Dispatches & Actions
  app.get('/api/dispatches', requireAuth(['firefighter', 'station_dispatcher', 'national_admin']), (req: AuthenticatedRequest, res) => {
    const stationId = req.query.station_id ? String(req.query.station_id) : undefined;
    let sql = `
      SELECT d.*, fs.station_name, fe.vehicle_number, u.name AS firefighter_name
      FROM dispatches d
      LEFT JOIN fire_stations fs ON fs.station_id = d.station_id
      LEFT JOIN fire_engines fe ON fe.vehicle_id = d.vehicle_id
      LEFT JOIN users u ON u.user_id = d.firefighter_id
      WHERE 1=1
    `;
    const params: unknown[] = [];
    if (stationId) {
      sql += ' AND d.station_id = ?';
      params.push(stationId);
    }
    sql += ' ORDER BY d.assigned_at DESC';
    const rows = db.prepare(sql).all(...params) as unknown as DispatchRecord[];
    res.json({ dispatches: rows });
  });

  app.post('/api/dispatches/:id/respond', requireAuth(['firefighter', 'station_dispatcher', 'national_admin']), (req: AuthenticatedRequest, res) => {
    const dispatchId = req.params.id;
    const { action, rejection_reason } = req.body as { action?: 'ACCEPT' | 'REJECT'; rejection_reason?: string };
    const dispatch = db.prepare('SELECT * FROM dispatches WHERE dispatch_id = ?').get(dispatchId) as
      | Record<string, unknown>
      | undefined;
    if (!dispatch) return res.status(404).json({ error: 'Dispatch record not found.' });

    const now = new Date().toISOString();
    const incidentId = String(dispatch.incident_id);

    if (action === 'REJECT') {
      if (!rejection_reason || !rejection_reason.trim()) {
        return res.status(400).json({ error: 'A mandatory reason is required when rejecting an assignment.' });
      }
      db.prepare('UPDATE dispatches SET dispatch_status = ?, rejection_reason = ? WHERE dispatch_id = ?').run(
        'REJECTED',
        rejection_reason.trim(),
        dispatchId
      );
      if (dispatch.vehicle_id) {
        db.prepare("UPDATE fire_engines SET availability = 'AVAILABLE', assigned_incident_id = NULL WHERE vehicle_id = ?").run(
          dispatch.vehicle_id
        );
      }
      db.prepare('UPDATE incidents SET escalated = 1, escalated_at = ?, incident_status = ?, updated_at = ? WHERE incident_id = ?').run(
        now,
        'DISPATCHER ACKNOWLEDGED',
        now,
        incidentId
      );
      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'DISPATCH_REJECTED',
        incidentId,
        `Dispatch ${dispatchId} rejected: ${rejection_reason.trim()}`
      );
    } else {
      db.prepare('UPDATE dispatches SET dispatch_status = ?, firefighter_id = COALESCE(firefighter_id, ?) WHERE dispatch_id = ?').run(
        'ACCEPTED',
        req.authUser!.user_id,
        dispatchId
      );
      writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'DISPATCH_ACCEPTED', incidentId, `Accepted ${dispatchId}`);
    }

    const updatedInc = getIncidentWithDispatch(incidentId, false);
    if (updatedInc) broadcast('incident:updated', updatedInc);
    broadcast('dispatch:updated', { dispatch_id: dispatchId, incident_id: incidentId });
    res.json({ ok: true, incident: updatedInc });
  });

  // Update Incident & Response Status Progression
  app.post(
    '/api/incidents/:id/status',
    requireAuth(['firefighter', 'station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const incidentId = req.params.id;
      const { status, completion_notes, rescued_count } = req.body as {
        status?: IncidentStatus;
        completion_notes?: string;
        rescued_count?: number;
      };
      if (!status || !INCIDENT_STATUS_ORDER.includes(status)) {
        return res.status(400).json({ error: 'Valid emergency incident status is required.' });
      }

      const existing = getIncidentWithDispatch(incidentId, true);
      if (!existing) return res.status(404).json({ error: 'Incident not found.' });

      const now = new Date().toISOString();
      db.prepare('UPDATE incidents SET incident_status = ?, updated_at = ? WHERE incident_id = ?').run(status, now, incidentId);

      if (status === 'TEAM ON THE WAY') {
        db.prepare("UPDATE dispatches SET dispatch_status = 'ON_WAY', dispatched_at = COALESCE(dispatched_at, ?) WHERE incident_id = ? AND dispatch_status != 'REJECTED'").run(
          now,
          incidentId
        );
      } else if (status === 'ARRIVED AT LOCATION') {
        db.prepare("UPDATE dispatches SET dispatch_status = 'ARRIVED', arrival_at = COALESCE(arrival_at, ?) WHERE incident_id = ? AND dispatch_status != 'REJECTED'").run(
          now,
          incidentId
        );
      } else if (status === 'FIRE UNDER CONTROL') {
        db.prepare("UPDATE dispatches SET dispatch_status = 'UNDER_CONTROL' WHERE incident_id = ? AND dispatch_status != 'REJECTED'").run(
          incidentId
        );
      } else if (status === 'INCIDENT RESOLVED') {
        db.prepare(
          "UPDATE dispatches SET dispatch_status = 'RESOLVED', resolved_at = ?, completion_notes = COALESCE(?, completion_notes), rescued_count = COALESCE(?, rescued_count) WHERE incident_id = ? AND dispatch_status != 'REJECTED'"
        ).run(now, completion_notes || null, rescued_count ?? null, incidentId);
        db.prepare(
          "UPDATE fire_engines SET availability = 'AVAILABLE', assigned_incident_id = NULL WHERE assigned_incident_id = ?"
        ).run(incidentId);
      }

      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'STATUS_UPDATED',
        incidentId,
        `Status transitioned to ${status}${completion_notes ? ` | Notes: ${completion_notes}` : ''}`
      );

      const updated = getIncidentWithDispatch(incidentId, true)!;
      broadcast('incident:updated', getIncidentWithDispatch(incidentId, false));
      res.json({ incident: updated });
    }
  );

  // Notifications & Retry
  app.get('/api/notifications', requireAuth(['station_dispatcher', 'national_admin', 'firefighter']), (_req, res) => {
    const rows = db.prepare('SELECT * FROM notifications ORDER BY sent_at DESC LIMIT 100').all();
    res.json({
      notifications: rows.map((r) => ({
        ...r,
        is_simulated: Boolean(r.is_simulated),
      })),
    });
  });

  app.post('/api/notifications/:id/retry', requireAuth(['station_dispatcher', 'national_admin']), (req: AuthenticatedRequest, res) => {
    const updated = retryNotification(req.params.id);
    if (!updated) return res.status(404).json({ error: 'Notification not found.' });
    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'NOTIFICATION_RETRIED', req.params.id, `Attempt #${updated.attempts}`);
    res.json({ notification: updated });
  });

  // Audit Logs & Users (National Admin)
  app.get('/api/audit-logs', requireAuth(['national_admin', 'station_dispatcher']), (_req, res) => {
    const rows = db.prepare('SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 200').all();
    res.json({ logs: rows });
  });

  app.get('/api/users', requireAuth(['national_admin', 'station_dispatcher']), (_req, res) => {
    const rows = db
      .prepare('SELECT user_id, name, phone, email, role, station_id, preferred_language, account_status, mfa_enabled, is_demo, created_at FROM users ORDER BY created_at DESC')
      .all();
    res.json({
      users: rows.map((r) => ({
        ...r,
        mfa_enabled: Boolean(r.mfa_enabled),
        is_demo: Boolean(r.is_demo),
      })),
    });
  });

  app.patch('/api/users/:id', requireAuth(['national_admin']), (req: AuthenticatedRequest, res) => {
    const { role, account_status, station_id } = req.body as {
      role?: UserRole;
      account_status?: 'ACTIVE' | 'SUSPENDED';
      station_id?: string | null;
    };
    db.prepare(
      'UPDATE users SET role = COALESCE(?, role), account_status = COALESCE(?, account_status), station_id = COALESCE(?, station_id) WHERE user_id = ?'
    ).run(role || null, account_status || null, station_id !== undefined ? station_id : null, req.params.id);

    writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'USER_PERMISSIONS_UPDATED', req.params.id, JSON.stringify(req.body));
    const updated = db
      .prepare('SELECT user_id, name, phone, email, role, station_id, preferred_language, account_status, mfa_enabled, is_demo FROM users WHERE user_id = ?')
      .get(req.params.id);
    res.json({ user: updated });
  });

  // National Admin Analytics
  app.get('/api/analytics', requireAuth(['station_dispatcher', 'national_admin']), (req, res) => {
    const province = req.query.province ? String(req.query.province) : undefined;
    const severity = req.query.severity ? String(req.query.severity) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;

    let where = 'WHERE 1=1';
    const params: unknown[] = [];
    if (province) {
      where += ' AND province = ?';
      params.push(province);
    }
    if (severity) {
      where += ' AND severity = ?';
      params.push(severity);
    }
    if (status) {
      where += ' AND incident_status = ?';
      params.push(status);
    }

    const incidents = db.prepare(`SELECT * FROM incidents ${where}`).all(...params);
    const dispatches = db.prepare('SELECT * FROM dispatches').all();
    const engines = db.prepare('SELECT * FROM fire_engines').all();
    const stations = db.prepare('SELECT * FROM fire_stations').all();

    const byProvinceMap = new Map<string, number>();
    const byCityMap = new Map<string, number>();
    const bySeverityMap = new Map<string, number>();
    const byStatusMap = new Map<string, number>();

    let active = 0;
    let resolved = 0;
    let cancelled = 0;
    let escalated = 0;

    for (const inc of incidents) {
      const st = String(inc.incident_status);
      if (st === 'INCIDENT RESOLVED') resolved++;
      else if (st === 'CANCELLED') cancelled++;
      else active++;

      if (Boolean(inc.escalated)) escalated++;

      const p = String(inc.province);
      const c = String(inc.city);
      const sev = String(inc.severity);
      byProvinceMap.set(p, (byProvinceMap.get(p) || 0) + 1);
      byCityMap.set(c, (byCityMap.get(c) || 0) + 1);
      bySeverityMap.set(sev, (bySeverityMap.get(sev) || 0) + 1);
      byStatusMap.set(st, (byStatusMap.get(st) || 0) + 1);
    }

    // Response SLA averages
    const incCreatedMap = new Map<string, number>();
    for (const inc of incidents) {
      incCreatedMap.set(String(inc.incident_id), new Date(String(inc.created_at)).getTime());
    }

    let ackSum = 0;
    let ackCount = 0;
    let dispSum = 0;
    let dispCount = 0;
    let arrSum = 0;
    let arrCount = 0;

    const stationCounts = new Map<string, { active: number; total: number }>();

    for (const d of dispatches) {
      const incId = String(d.incident_id);
      const createdMs = incCreatedMap.get(incId);
      if (createdMs) {
        if (d.acknowledged_at) {
          ackSum += Math.max(0, (new Date(String(d.acknowledged_at)).getTime() - createdMs) / 1000);
          ackCount++;
        }
        if (d.dispatched_at) {
          dispSum += Math.max(0, (new Date(String(d.dispatched_at)).getTime() - createdMs) / 1000);
          dispCount++;
        }
        if (d.arrival_at) {
          arrSum += Math.max(0, (new Date(String(d.arrival_at)).getTime() - createdMs) / 1000);
          arrCount++;
        }
      }
      const stId = String(d.station_id);
      const curr = stationCounts.get(stId) || { active: 0, total: 0 };
      curr.total++;
      if (d.dispatch_status !== 'RESOLVED' && d.dispatch_status !== 'REJECTED') curr.active++;
      stationCounts.set(stId, curr);
    }

    res.json({
      total_incidents: incidents.length,
      active_emergencies: active,
      resolved_incidents: resolved,
      cancelled_incidents: cancelled,
      escalated_incidents: escalated,
      available_engines: engines.filter((e) => e.availability === 'AVAILABLE').length,
      total_engines: engines.length,
      operational_stations: stations.filter((s) => s.operational_status !== 'OFFLINE').length,
      avg_acknowledgment_sec: ackCount ? Math.round(ackSum / ackCount) : 0,
      avg_dispatch_sec: dispCount ? Math.round(dispSum / dispCount) : 0,
      avg_arrival_sec: arrCount ? Math.round(arrSum / arrCount) : 0,
      by_province: Array.from(byProvinceMap.entries()).map(([province, count]) => ({ province, count })),
      by_city: Array.from(byCityMap.entries()).map(([city, count]) => ({ city, count })),
      by_severity: Array.from(bySeverityMap.entries()).map(([severity, count]) => ({ severity, count })),
      by_status: Array.from(byStatusMap.entries()).map(([status, count]) => ({ status, count })),
      station_workload: stations.map((s) => {
        const w = stationCounts.get(String(s.station_id)) || { active: 0, total: 0 };
        return {
          station_id: String(s.station_id),
          station_name: String(s.station_name),
          city: String(s.city),
          active_count: w.active,
          total_count: w.total,
        };
      }),
    });
  });

  // Optional AI Emergency Assistant (Bilingual Urdu/English, server-side Gemini)
  app.post('/api/ai/analyze-report', aiLimiter, async (req, res) => {
    const { text } = req.body as { text?: string };
    if (!text || text.trim().length < 4) {
      return res.status(400).json({ error: 'Please provide an emergency description in Urdu or English.' });
    }
    try {
      const activeRows = db
        .prepare("SELECT incident_id, city, address, incident_type, description, created_at FROM incidents WHERE incident_status NOT IN ('INCIDENT RESOLVED', 'CANCELLED') ORDER BY created_at DESC LIMIT 15")
        .all() as unknown as Pick<Incident, 'incident_id' | 'city' | 'address' | 'incident_type' | 'description' | 'created_at'>[];
      const analysis = await analyzeEmergencyReport(text.trim(), activeRows);
      res.json({ analysis });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI assistant service unavailable.',
      });
    }
  });

  app.post(
    '/api/ai/triage/:id',
    aiLimiter,
    requireAuth(['station_dispatcher', 'national_admin']),
    async (req: AuthenticatedRequest, res) => {
      const inc = getIncidentWithDispatch(req.params.id, true);
      if (!inc) return res.status(404).json({ error: 'Incident not found.' });
      try {
        const activeRows = db
          .prepare("SELECT incident_id, city, address, incident_type, description, created_at FROM incidents WHERE incident_id != ? AND incident_status NOT IN ('INCIDENT RESOLVED', 'CANCELLED') ORDER BY created_at DESC LIMIT 15")
          .all(inc.incident_id) as unknown as Pick<Incident, 'incident_id' | 'city' | 'address' | 'incident_type' | 'description' | 'created_at'>[];

        const combined = `Type: ${inc.incident_type}. Severity: ${inc.severity}. Location: ${inc.address}, ${inc.city}, ${inc.province}. Description: ${inc.description}. Affected people: ${inc.affected_people ?? 'unknown'}.`;
        const analysis = await analyzeEmergencyReport(combined, activeRows);

        db.prepare('UPDATE incidents SET ai_summary = ? WHERE incident_id = ?').run(
          analysis.summary_en,
          inc.incident_id
        );
        writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'AI_TRIAGE_REVIEWED', inc.incident_id, analysis.priority_rationale);
        res.json({ analysis });
      } catch (err) {
        res.status(502).json({
          error: err instanceof Error ? err.message : 'AI triage unavailable.',
        });
      }
    }
  );

  // Fire-Suppression & Thermal Life-Saving Drones
  app.get('/api/drones', optionalAuth, (req: AuthenticatedRequest, res) => {
    const incidentId = req.query.incident_id ? String(req.query.incident_id) : undefined;
    let sql = 'SELECT * FROM rescue_drones WHERE 1=1';
    const params: unknown[] = [];
    if (incidentId) {
      sql += ' AND assigned_incident_id = ?';
      params.push(incidentId);
    }
    sql += ' ORDER BY callsign ASC';
    const rows = db.prepare(sql).all(...params);
    res.json({ drones: rows.map((r) => rowToDrone(r)) });
  });

  app.post(
    '/api/drones/:id/instruct',
    requireAuth(['firefighter', 'station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const droneId = req.params.id;
      const existingRow = db.prepare('SELECT * FROM rescue_drones WHERE drone_id = ?').get(droneId) as
        | Record<string, unknown>
        | undefined;
      if (!existingRow) return res.status(404).json({ error: 'Rescue drone not found.' });

      const { incident_id, instruction, instruction_note } = req.body as {
        incident_id?: string;
        instruction?: DroneInstruction;
        instruction_note?: string;
      };

      const allowedInstructions: DroneInstruction[] = [
        'SUPPRESS_FIRE',
        'THERMAL_RESCUE_SCAN',
        'DROP_SUPPRESSANT_AND_RESCUE',
        'EVACUATION_VOICE_BROADCAST',
        'RETURN_TO_BASE',
      ];
      if (!instruction || !allowedInstructions.includes(instruction)) {
        return res.status(400).json({ error: 'Valid drone instruction is required.' });
      }

      const now = new Date().toISOString();

      if (instruction === 'RETURN_TO_BASE') {
        const station = db
          .prepare('SELECT latitude, longitude FROM fire_stations WHERE station_id = ?')
          .get(String(existingRow.station_id)) as { latitude: number; longitude: number } | undefined;
        db.prepare(
          `UPDATE rescue_drones
           SET status = 'STANDBY', altitude_m = 0, battery_pct = 100, suppressant_load_pct = 100,
               current_lat = ?, current_lng = ?, assigned_incident_id = NULL,
               current_instruction = 'RETURN_TO_BASE', instruction_note = ?,
               detected_humans_json = '[]', fire_intensity_pct = 0, updated_at = ?
           WHERE drone_id = ?`
        ).run(
          station?.latitude ?? existingRow.current_lat,
          station?.longitude ?? existingRow.current_lng,
          instruction_note || 'Returned to base and recharged',
          now,
          droneId
        );
        const updated = rowToDrone(db.prepare('SELECT * FROM rescue_drones WHERE drone_id = ?').get(droneId)!);
        writeAuditLog(req.authUser!.user_id, req.authUser!.role, 'DRONE_RETURNED_TO_BASE', droneId, updated.callsign);
        broadcast('drone:updated', updated);
        return res.json({ drone: updated });
      }

      if (!incident_id) {
        return res.status(400).json({ error: 'Incident ID is required to instruct a rescue drone.' });
      }
      const inc = getIncidentWithDispatch(incident_id, true);
      if (!inc) return res.status(404).json({ error: 'Target incident not found.' });

      const nextStatus: DroneStatus =
        instruction === 'SUPPRESS_FIRE' ? 'SUPPRESSING_FIRE' : 'SAVING_LIVES';

      const existingDrone = rowToDrone(existingRow);
      const switchingIncident = existingDrone.assigned_incident_id !== inc.incident_id;
      let detectedHumans = switchingIncident ? [] : existingDrone.detected_humans;

      if (detectedHumans.length === 0) {
        const count = Math.max(2, Math.min(4, inc.affected_people || 2));
        const offsets: Array<[number, number, string]> = [
          [0.00022, 0.00024, 'North Wing / Upper Floor'],
          [-0.00018, -0.00021, 'East Corridor / Exit Route'],
          [0.00015, -0.00025, 'Rooftop / Terrace Zone'],
          [-0.00024, 0.00016, 'Ground Floor Rear Access'],
        ];
        detectedHumans = Array.from({ length: count }).map((_, idx) => ({
          id: `LIFE-${String(idx + 1).padStart(2, '0')}`,
          label: `Thermal Human Signature #${idx + 1} (${offsets[idx][2]})`,
          lat: Math.round((inc.latitude + offsets[idx][0]) * 100000) / 100000,
          lng: Math.round((inc.longitude + offsets[idx][1]) * 100000) / 100000,
          status: 'DETECTED_AT_RISK' as const,
          confidence: 'Thermal 37.0°C · Confirmed',
        }));
      }

      const initialFire =
        !switchingIncident && existingDrone.fire_intensity_pct > 0
          ? existingDrone.fire_intensity_pct
          : inc.severity === 'CRITICAL'
          ? 90
          : inc.severity === 'HIGH'
          ? 75
          : 55;

      db.prepare(
        `UPDATE rescue_drones
         SET status = ?, altitude_m = 45, current_lat = ?, current_lng = ?,
             assigned_incident_id = ?, current_instruction = ?, instruction_note = ?,
             detected_humans_json = ?, fire_intensity_pct = ?, updated_at = ?
         WHERE drone_id = ?`
      ).run(
        nextStatus,
        Math.round((inc.latitude - 0.00028) * 100000) / 100000,
        Math.round((inc.longitude - 0.00028) * 100000) / 100000,
        inc.incident_id,
        instruction,
        (instruction_note || `Immediate command: ${instruction.replaceAll('_', ' ')}`).trim(),
        JSON.stringify(detectedHumans),
        initialFire,
        now,
        droneId
      );

      const updated = rowToDrone(db.prepare('SELECT * FROM rescue_drones WHERE drone_id = ?').get(droneId)!);
      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'DRONE_INSTRUCTED',
        inc.incident_id,
        `${updated.callsign} instructed: ${instruction} (${detectedHumans.length} human lives scanned)`
      );
      broadcast('drone:updated', updated);
      return res.json({ drone: updated });
    }
  );

  app.post(
    '/api/drones/:id/progress',
    requireAuth(['firefighter', 'station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const droneId = req.params.id;
      const existingRow = db.prepare('SELECT * FROM rescue_drones WHERE drone_id = ?').get(droneId) as
        | Record<string, unknown>
        | undefined;
      if (!existingRow) return res.status(404).json({ error: 'Rescue drone not found.' });

      const drone = rowToDrone(existingRow);
      const { action, human_id } = req.body as {
        action?: 'ENGAGE_FIRE_SUPPRESSION' | 'SAVE_HUMAN_LIFE' | 'RECALL_BASE';
        human_id?: string;
      };
      const now = new Date().toISOString();

      if (action === 'ENGAGE_FIRE_SUPPRESSION') {
        const nextFire = Math.max(0, drone.fire_intensity_pct - 40);
        const nextSuppressant = Math.max(0, drone.suppressant_load_pct - 25);
        const nextBattery = Math.max(10, drone.battery_pct - 5);
        const nextStatus: DroneStatus = nextFire === 0 ? 'SAVING_LIVES' : 'SUPPRESSING_FIRE';

        db.prepare(
          `UPDATE rescue_drones
           SET fire_intensity_pct = ?, suppressant_load_pct = ?, battery_pct = ?, status = ?, updated_at = ?
           WHERE drone_id = ?`
        ).run(nextFire, nextSuppressant, nextBattery, nextStatus, now, droneId);

        if (nextFire === 0 && drone.assigned_incident_id) {
          db.prepare(
            "UPDATE incidents SET incident_status = 'FIRE UNDER CONTROL', updated_at = ? WHERE incident_id = ? AND incident_status NOT IN ('INCIDENT RESOLVED', 'CANCELLED')"
          ).run(now, drone.assigned_incident_id);
          const updatedInc = getIncidentWithDispatch(drone.assigned_incident_id, false);
          if (updatedInc) broadcast('incident:updated', updatedInc);
        }

        writeAuditLog(
          req.authUser!.user_id,
          req.authUser!.role,
          'DRONE_FIRE_SUPPRESSION_PASS',
          drone.assigned_incident_id || droneId,
          `${drone.callsign} suppressed fire to ${nextFire}% intensity`
        );
      } else if (action === 'SAVE_HUMAN_LIFE') {
        let incremented = 0;
        const nextHumans = drone.detected_humans.map((h) => {
          if ((!human_id || h.id === human_id) && h.status !== 'SAVED_BY_RESCUE') {
            incremented++;
            return { ...h, status: 'SAVED_BY_RESCUE' as const };
          }
          return h;
        });
        const nextSavedTotal = drone.lives_saved_count + incremented;
        db.prepare(
          `UPDATE rescue_drones
           SET detected_humans_json = ?, lives_saved_count = ?, status = 'SAVING_LIVES', updated_at = ?
           WHERE drone_id = ?`
        ).run(JSON.stringify(nextHumans), nextSavedTotal, now, droneId);

        writeAuditLog(
          req.authUser!.user_id,
          req.authUser!.role,
          'HUMAN_LIFE_SAVED',
          drone.assigned_incident_id || droneId,
          `${drone.callsign} confirmed ${incremented} trapped human life saved (total: ${nextSavedTotal})`
        );
      } else if (action === 'RECALL_BASE') {
        const station = db
          .prepare('SELECT latitude, longitude FROM fire_stations WHERE station_id = ?')
          .get(drone.station_id) as { latitude: number; longitude: number } | undefined;
        db.prepare(
          `UPDATE rescue_drones
           SET status = 'STANDBY', altitude_m = 0, battery_pct = 100, suppressant_load_pct = 100,
               current_lat = ?, current_lng = ?, assigned_incident_id = NULL,
               current_instruction = 'RETURN_TO_BASE', detected_humans_json = '[]',
               fire_intensity_pct = 0, updated_at = ?
           WHERE drone_id = ?`
        ).run(station?.latitude ?? drone.current_lat, station?.longitude ?? drone.current_lng, now, droneId);
      } else {
        return res.status(400).json({ error: 'Valid drone progress action is required.' });
      }

      const updated = rowToDrone(db.prepare('SELECT * FROM rescue_drones WHERE drone_id = ?').get(droneId)!);
      broadcast('drone:updated', updated);
      return res.json({ drone: updated });
    }
  );

  // Complainant Support & Grievance Management
  const allowedComplaintCategories: ComplaintCategory[] = [
    'RESPONSE_DELAY',
    'FIRE_HAZARD_VIOLATION',
    'DISPATCH_CONDUCT',
    'EQUIPMENT_OR_HYDRANT',
    'FALSE_STATUS_DISPUTE',
    'GENERAL_GRIEVANCE',
  ];
  const allowedComplaintPriorities: ComplaintPriority[] = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'];
  const allowedComplaintStatuses: ComplaintStatus[] = [
    'OPEN',
    'UNDER_REVIEW',
    'ESCALATED',
    'RESOLVED',
    'DISMISSED',
  ];

  function createAndPersistComplaint(params: {
    incident_id?: string | null;
    complainant_name?: string | null;
    complainant_phone?: string | null;
    is_anonymous?: boolean;
    city: string;
    province: string;
    category: ComplaintCategory;
    priority: ComplaintPriority;
    subject: string;
    description: string;
    ai_triage_summary?: string | null;
    actorId: string;
    actorRole: string;
    includePii: boolean;
  }): ComplaintRecord {
    const complaintId = nextComplaintId();
    const now = new Date().toISOString();
    const cleanCity = String(params.city || 'Islamabad').trim().slice(0, 80);
    const cleanProvince = String(params.province || 'Islamabad Capital Territory').trim().slice(0, 80);
    const cleanCategory = allowedComplaintCategories.includes(params.category)
      ? params.category
      : 'GENERAL_GRIEVANCE';
    const cleanPriority = allowedComplaintPriorities.includes(params.priority) ? params.priority : 'MEDIUM';
    const cleanSubject = String(params.subject || 'Citizen Fire Rescue Complaint').trim().slice(0, 180);
    const cleanDesc = String(params.description || '').trim().slice(0, 2000);
    const cleanIncidentId = params.incident_id ? String(params.incident_id).trim().toUpperCase() : null;
    const verifiedIncident = cleanIncidentId
      ? (db.prepare('SELECT incident_id FROM incidents WHERE incident_id = ?').get(cleanIncidentId) as
          | { incident_id: string }
          | undefined)
      : undefined;

    const stationMatch = db
      .prepare("SELECT station_id FROM fire_stations WHERE LOWER(city) = LOWER(?) AND operational_status != 'OFFLINE' LIMIT 1")
      .get(cleanCity) as { station_id: string } | undefined;

    const isAnon = Boolean(params.is_anonymous || (!params.complainant_name && !params.complainant_phone));
    const initialStatus: ComplaintStatus = cleanPriority === 'URGENT' ? 'ESCALATED' : 'OPEN';

    db.prepare(
      `INSERT INTO complaints (
        complaint_id, incident_id, complainant_name, complainant_phone, is_anonymous,
        city, province, category, priority, subject, description, status,
        resolution_notes, ai_triage_summary, assigned_station_id, is_demo, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(
      complaintId,
      verifiedIncident ? verifiedIncident.incident_id : null,
      isAnon ? null : (params.complainant_name || '').trim().slice(0, 120) || null,
      isAnon ? null : (params.complainant_phone || '').trim().slice(0, 40) || null,
      isAnon ? 1 : 0,
      cleanCity,
      cleanProvince,
      cleanCategory,
      cleanPriority,
      cleanSubject,
      cleanDesc,
      initialStatus,
      initialStatus === 'ESCALATED' ? 'Auto-escalated due to URGENT priority.' : null,
      params.ai_triage_summary ? String(params.ai_triage_summary).trim().slice(0, 600) : null,
      stationMatch?.station_id || null,
      now,
      now
    );

    const row = db
      .prepare(
        `SELECT c.*, fs.station_name AS assigned_station_name
         FROM complaints c
         LEFT JOIN fire_stations fs ON fs.station_id = c.assigned_station_id
         WHERE c.complaint_id = ?`
      )
      .get(complaintId) as Record<string, unknown>;

    writeAuditLog(
      params.actorId,
      params.actorRole,
      'COMPLAINT_FILED',
      complaintId,
      `${cleanCategory} (${cleanPriority}) in ${cleanCity}: ${cleanSubject}`
    );

    const publicRecord = rowToComplaint(row, false);
    broadcast('complaint:created', publicRecord);
    return rowToComplaint(row, params.includePii);
  }

  app.get('/api/complaints', optionalAuth, (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role;
    const includePii = role === 'station_dispatcher' || role === 'national_admin' || role === 'firefighter';
    const statusFilter = req.query.status ? String(req.query.status) : undefined;
    const cityFilter = req.query.city ? String(req.query.city) : undefined;
    const queryId = req.query.complaint_id ? String(req.query.complaint_id).trim().toUpperCase() : undefined;

    let sql = `SELECT c.*, fs.station_name AS assigned_station_name
               FROM complaints c
               LEFT JOIN fire_stations fs ON fs.station_id = c.assigned_station_id
               WHERE 1=1`;
    const params: unknown[] = [];

    if (queryId) {
      sql += ' AND UPPER(c.complaint_id) = ?';
      params.push(queryId);
    }
    if (statusFilter) {
      sql += ' AND c.status = ?';
      params.push(statusFilter);
    }
    if (cityFilter) {
      sql += ' AND LOWER(c.city) = LOWER(?)';
      params.push(cityFilter);
    }
    sql += ' ORDER BY c.created_at DESC LIMIT 100';

    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    res.json({ complaints: rows.map((r) => rowToComplaint(r, includePii)) });
  });

  app.post('/api/complaints', sosLimiter, optionalAuth, (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      incident_id?: string | null;
      complainant_name?: string;
      complainant_phone?: string;
      is_anonymous?: boolean;
      city?: string;
      province?: string;
      category?: ComplaintCategory;
      priority?: ComplaintPriority;
      subject?: string;
      description?: string;
    };

    if (!body.subject || body.subject.trim().length < 4 || !body.description || body.description.trim().length < 8) {
      return res.status(400).json({ error: 'Please provide both a subject and detailed description (minimum 8 characters).' });
    }

    const created = createAndPersistComplaint({
      incident_id: body.incident_id || null,
      complainant_name: body.complainant_name || req.authUser?.name || null,
      complainant_phone: body.complainant_phone || req.authUser?.phone || null,
      is_anonymous: Boolean(body.is_anonymous),
      city: body.city || 'Islamabad',
      province: body.province || 'Islamabad Capital Territory',
      category: body.category || 'GENERAL_GRIEVANCE',
      priority: body.priority || 'MEDIUM',
      subject: body.subject,
      description: body.description,
      actorId: req.authUser?.user_id || 'PUBLIC_CITIZEN',
      actorRole: req.authUser?.role || 'citizen',
      includePii: Boolean(req.authUser),
    });

    res.status(201).json({ complaint: created });
  });

  app.patch(
    '/api/complaints/:id',
    requireAuth(['station_dispatcher', 'national_admin']),
    (req: AuthenticatedRequest, res) => {
      const complaintId = String(req.params.id || '').trim().toUpperCase();
      const existing = db.prepare('SELECT * FROM complaints WHERE complaint_id = ?').get(complaintId) as
        | Record<string, unknown>
        | undefined;
      if (!existing) return res.status(404).json({ error: 'Complaint not found.' });

      const { status, resolution_notes, assigned_station_id } = req.body as {
        status?: ComplaintStatus;
        resolution_notes?: string;
        assigned_station_id?: string;
      };

      const nextStatus = status && allowedComplaintStatuses.includes(status) ? status : (existing.status as ComplaintStatus);
      const nextNotes =
        resolution_notes !== undefined
          ? String(resolution_notes).trim().slice(0, 1000) || null
          : existing.resolution_notes
          ? String(existing.resolution_notes)
          : null;
      const nextStation =
        assigned_station_id !== undefined
          ? assigned_station_id || null
          : existing.assigned_station_id
          ? String(existing.assigned_station_id)
          : null;
      const now = new Date().toISOString();

      db.prepare(
        'UPDATE complaints SET status = ?, resolution_notes = ?, assigned_station_id = ?, updated_at = ? WHERE complaint_id = ?'
      ).run(nextStatus, nextNotes, nextStation, now, complaintId);

      const updatedRow = db
        .prepare(
          `SELECT c.*, fs.station_name AS assigned_station_name
           FROM complaints c
           LEFT JOIN fire_stations fs ON fs.station_id = c.assigned_station_id
           WHERE c.complaint_id = ?`
        )
        .get(complaintId) as Record<string, unknown>;

      writeAuditLog(
        req.authUser!.user_id,
        req.authUser!.role,
        'COMPLAINT_UPDATED',
        complaintId,
        `Status -> ${nextStatus}${nextNotes ? ` | Notes: ${nextNotes}` : ''}`
      );

      broadcast('complaint:updated', rowToComplaint(updatedRow, false));
      return res.json({ complaint: rowToComplaint(updatedRow, true) });
    }
  );

  // Conversational AI Complainant Agent (server-side Gemini + SQLite tools)
  app.post('/api/agent/complaint', aiLimiter, optionalAuth, async (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      messages?: Array<{ role: 'user' | 'assistant'; text: string }>;
      lang?: 'en' | 'ur';
      incident_id?: string;
      city?: string;
    };

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return res.status(400).json({ error: 'Please send a message to start chatting with the Complainant AI Agent.' });
    }

    const sanitizedMessages = body.messages
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
      .map((m) => ({ role: m.role, text: m.text.trim().slice(0, 2000) }));

    if (sanitizedMessages.length === 0) {
      return res.status(400).json({ error: 'Message text cannot be empty.' });
    }

    const role = req.authUser?.role;
    const includePii = role === 'station_dispatcher' || role === 'national_admin' || role === 'firefighter';

    try {
      const result = await runComplainantAgentTurn(sanitizedMessages, {
        preferredLang: body.lang === 'ur' ? 'ur' : 'en',
        contextIncidentId: body.incident_id ? String(body.incident_id).trim().toUpperCase() : undefined,
        contextCity: body.city ? String(body.city).trim() : undefined,
        handlers: {
          lookupIncident: (incidentId) => {
            const inc = getIncidentWithDispatch(incidentId, includePii);
            if (!inc) return null;
            const activeDrone = db
              .prepare('SELECT callsign, status, fire_intensity_pct, lives_saved_count FROM rescue_drones WHERE assigned_incident_id = ? LIMIT 1')
              .get(incidentId) as Record<string, unknown> | undefined;
            return {
              incident_id: inc.incident_id,
              incident_type: inc.incident_type,
              severity: inc.severity,
              incident_status: inc.incident_status,
              city: inc.city,
              province: inc.province,
              address: inc.address,
              created_at: inc.created_at,
              escalated: inc.escalated,
              assigned_station_name: inc.assigned_station_name,
              assigned_vehicle_number: inc.assigned_vehicle_number,
              is_demo: inc.is_demo,
              rescue_drone: activeDrone || null,
            };
          },
          lookupComplaint: (complaintId) => {
            const row = db
              .prepare(
                `SELECT c.*, fs.station_name AS assigned_station_name
                 FROM complaints c
                 LEFT JOIN fire_stations fs ON fs.station_id = c.assigned_station_id
                 WHERE UPPER(c.complaint_id) = ?`
              )
              .get(complaintId) as Record<string, unknown> | undefined;
            return row ? rowToComplaint(row, includePii) : null;
          },
          listStationsByCity: (city) => {
            const sql = city
              ? 'SELECT station_id, station_name, city, province, operational_status, verification_status, is_demo FROM fire_stations WHERE LOWER(city) LIKE LOWER(?) LIMIT 8'
              : 'SELECT station_id, station_name, city, province, operational_status, verification_status, is_demo FROM fire_stations LIMIT 8';
            const rows = (city ? db.prepare(sql).all(`%${city}%`) : db.prepare(sql).all()) as Array<
              Record<string, unknown>
            >;
            return rows;
          },
          fileComplaint: (args) =>
            createAndPersistComplaint({
              ...args,
              complainant_name: args.complainant_name || req.authUser?.name || null,
              complainant_phone: args.complainant_phone || req.authUser?.phone || null,
              actorId: req.authUser?.user_id || 'AI_COMPLAINANT_AGENT',
              actorRole: req.authUser?.role || 'citizen',
              includePii,
            }),
          escalateComplaint: (complaintId, reason) => {
            const existing = db
              .prepare('SELECT * FROM complaints WHERE UPPER(complaint_id) = ?')
              .get(complaintId) as Record<string, unknown> | undefined;
            if (!existing) return null;
            const now = new Date().toISOString();
            const note = `Escalated via AI Complainant Agent: ${String(reason).slice(0, 300)}`;
            db.prepare('UPDATE complaints SET status = ?, resolution_notes = ?, updated_at = ? WHERE complaint_id = ?').run(
              'ESCALATED',
              note,
              now,
              String(existing.complaint_id)
            );
            const row = db
              .prepare(
                `SELECT c.*, fs.station_name AS assigned_station_name
                 FROM complaints c
                 LEFT JOIN fire_stations fs ON fs.station_id = c.assigned_station_id
                 WHERE c.complaint_id = ?`
              )
              .get(String(existing.complaint_id)) as Record<string, unknown>;
            writeAuditLog(
              req.authUser?.user_id || 'AI_COMPLAINANT_AGENT',
              req.authUser?.role || 'citizen',
              'COMPLAINT_ESCALATED',
              String(existing.complaint_id),
              note
            );
            broadcast('complaint:updated', rowToComplaint(row, false));
            return rowToComplaint(row, includePii);
          },
        },
      });

      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Complainant AI Agent is temporarily unavailable.',
      });
    }
  });
}
