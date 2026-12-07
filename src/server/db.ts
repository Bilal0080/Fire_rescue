import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'pfr.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      user_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('citizen','firefighter','station_dispatcher','national_admin')),
      station_id TEXT,
      preferred_language TEXT NOT NULL DEFAULT 'en',
      account_status TEXT NOT NULL DEFAULT 'ACTIVE',
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_code TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS geo_regions (
      geo_id TEXT PRIMARY KEY,
      country TEXT NOT NULL DEFAULT 'Pakistan',
      province TEXT NOT NULL,
      division TEXT NOT NULL,
      district TEXT NOT NULL,
      city TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fire_stations (
      station_id TEXT PRIMARY KEY,
      station_name TEXT NOT NULL,
      province TEXT NOT NULL,
      division TEXT NOT NULL,
      district TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      official_phone TEXT NOT NULL,
      verification_status TEXT NOT NULL,
      operational_status TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fire_engines (
      vehicle_id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL,
      vehicle_number TEXT NOT NULL UNIQUE,
      engine_type TEXT NOT NULL,
      availability TEXT NOT NULL,
      current_lat REAL,
      current_lng REAL,
      gps_authorized INTEGER NOT NULL DEFAULT 0,
      gps_updated_at TEXT,
      assigned_incident_id TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS incidents (
      incident_id TEXT PRIMARY KEY,
      reporter_id TEXT,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      reporter_name TEXT,
      reporter_phone TEXT,
      incident_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      affected_people INTEGER,
      media_json TEXT NOT NULL DEFAULT '[]',
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      address TEXT NOT NULL,
      province TEXT NOT NULL,
      district TEXT NOT NULL,
      city TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      incident_status TEXT NOT NULL,
      cancellation_reason TEXT,
      escalated INTEGER NOT NULL DEFAULT 0,
      escalated_at TEXT,
      duplicate_of TEXT,
      ai_summary TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS dispatches (
      dispatch_id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL,
      station_id TEXT NOT NULL,
      vehicle_id TEXT,
      firefighter_id TEXT,
      dispatcher_id TEXT,
      assigned_at TEXT NOT NULL,
      acknowledged_at TEXT,
      dispatched_at TEXT,
      arrival_at TEXT,
      resolved_at TEXT,
      dispatch_status TEXT NOT NULL,
      rejection_reason TEXT,
      completion_notes TEXT,
      rescued_count INTEGER
    );

    CREATE TABLE IF NOT EXISTS notifications (
      notification_id TEXT PRIMARY KEY,
      incident_id TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      recipient_label TEXT NOT NULL,
      channel TEXT NOT NULL,
      message TEXT NOT NULL,
      delivery_status TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 1,
      sent_at TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      log_id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      relevant_record TEXT NOT NULL,
      details TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hospitals (
      hospital_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      emergency_note TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rescue_drones (
      drone_id TEXT PRIMARY KEY,
      station_id TEXT NOT NULL,
      callsign TEXT NOT NULL UNIQUE,
      drone_type TEXT NOT NULL,
      status TEXT NOT NULL,
      battery_pct INTEGER NOT NULL DEFAULT 100,
      suppressant_load_pct INTEGER NOT NULL DEFAULT 100,
      altitude_m INTEGER NOT NULL DEFAULT 0,
      current_lat REAL,
      current_lng REAL,
      assigned_incident_id TEXT,
      current_instruction TEXT,
      instruction_note TEXT,
      detected_humans_json TEXT NOT NULL DEFAULT '[]',
      lives_saved_count INTEGER NOT NULL DEFAULT 0,
      fire_intensity_pct INTEGER NOT NULL DEFAULT 0,
      is_demo INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS complaints (
      complaint_id TEXT PRIMARY KEY,
      incident_id TEXT,
      complainant_name TEXT,
      complainant_phone TEXT,
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      category TEXT NOT NULL,
      priority TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL,
      resolution_notes TEXT,
      ai_triage_summary TEXT,
      assigned_station_id TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const regionCount = (db.prepare('SELECT COUNT(*) as c FROM geo_regions').get() as { c: number }).c;
  if (regionCount === 0) {
    seedInitialData();
  }
  const droneCount = (db.prepare('SELECT COUNT(*) as c FROM rescue_drones').get() as { c: number }).c;
  if (droneCount === 0) {
    seedRescueDrones();
  }
  const complaintCount = (db.prepare('SELECT COUNT(*) as c FROM complaints').get() as { c: number }).c;
  if (complaintCount === 0) {
    seedComplaints();
  }
}

export function seedRescueDrones(): void {
  const now = new Date().toISOString();
  const sampleHumans = JSON.stringify([
    {
      id: 'LIFE-01',
      label: 'Thermal Signature #1 (2nd Floor Window)',
      lat: 24.8617,
      lng: 67.0244,
      status: 'DETECTED_AT_RISK',
      confidence: 'Thermal 37.1°C · High',
    },
    {
      id: 'LIFE-02',
      label: 'Thermal Signature #2 (Stairwell Exit)',
      lat: 24.8613,
      lng: 67.0240,
      status: 'GUIDED_TO_SAFETY',
      confidence: 'Thermal 36.8°C · Moving',
    },
  ]);

  const insertDrone = db.prepare(
    `INSERT OR IGNORE INTO rescue_drones (
      drone_id, station_id, callsign, drone_type, status, battery_pct, suppressant_load_pct,
      altitude_m, current_lat, current_lng, assigned_incident_id, current_instruction,
      instruction_note, detected_humans_json, lives_saved_count, fire_intensity_pct, is_demo, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  );

  insertDrone.run(
    'DRN-KHI-01',
    'STN-KHI-01',
    'SHAHBAZ-KHI-01 [DEMO]',
    'Heavy Fire-Suppression & Thermal Life-Rescue UAV',
    'SAVING_LIVES',
    86,
    70,
    42,
    24.8612,
    67.0238,
    'PFR-2026-000001',
    'DROP_SUPPRESSANT_AND_RESCUE',
    'Deploy dry-chemical suppressant on 2nd floor & guide trapped occupants via speaker',
    sampleHumans,
    1,
    45,
    now
  );
  insertDrone.run(
    'DRN-LHE-01',
    'STN-LHE-01',
    'SHAHBAZ-LHE-01 [DEMO]',
    'Thermal Reconnaissance & Foam Drop UAV',
    'STANDBY',
    100,
    100,
    0,
    31.5105,
    74.3441,
    null,
    null,
    null,
    '[]',
    0,
    0,
    now
  );
  insertDrone.run(
    'DRN-ISB-01',
    'STN-ISB-01',
    'SHAHBAZ-ISB-01 [DEMO]',
    'High-Rise Fire-Suppression & Life-Line UAV',
    'STANDBY',
    98,
    100,
    0,
    33.7294,
    73.0764,
    null,
    null,
    null,
    '[]',
    0,
    0,
    now
  );
  insertDrone.run(
    'DRN-PEW-01',
    'STN-PEW-01',
    'SHAHBAZ-PEW-01 [DEMO]',
    'Thermal Search & Fire Extinguisher UAV',
    'STANDBY',
    95,
    100,
    0,
    34.0044,
    71.5453,
    null,
    null,
    null,
    '[]',
    0,
    0,
    now
  );
}

export function seedComplaints(): void {
  const now = new Date().toISOString();
  const fifteenMinAgo = new Date(Date.now() - 900 * 1000).toISOString();
  const insertComplaint = db.prepare(
    `INSERT OR IGNORE INTO complaints (
      complaint_id, incident_id, complainant_name, complainant_phone, is_anonymous,
      city, province, category, priority, subject, description, status,
      resolution_notes, ai_triage_summary, assigned_station_id, is_demo, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  );

  insertComplaint.run(
    'CMP-2026-000001',
    'PFR-2026-000002',
    'Tariq Mahmood [Demo Complainant]',
    '+92-300-0000099',
    0,
    'Lahore',
    'Punjab',
    'RESPONSE_DELAY',
    'URGENT',
    '[DEMO] Warehouse alert awaiting local station acknowledgment',
    'Reported smoke in Kot Lakhpat industrial road; incident shows ALERT RECEIVED for over 10 minutes without vehicle assignment.',
    'ESCALATED',
    'Auto-flagged for Lahore central dispatch supervisor follow-up.',
    'Urgent response-delay complaint linked to active CRITICAL warehouse fire PFR-2026-000002.',
    'STN-LHE-01',
    fifteenMinAgo,
    now
  );

  insertComplaint.run(
    'CMP-2026-000002',
    null,
    null,
    null,
    1,
    'Karachi',
    'Sindh',
    'FIRE_HAZARD_VIOLATION',
    'HIGH',
    '[DEMO] Locked emergency exit stairwell in commercial market',
    'Ground and 2nd floor emergency exit doors in Saddar garment plaza are padlocked with overloaded electrical junction boxes.',
    'UNDER_REVIEW',
    'Forwarded to Karachi South fire safety inspection desk.',
    'High-priority fire-safety violation complaint regarding blocked egress and electrical overload in Saddar, Karachi.',
    'STN-KHI-01',
    fifteenMinAgo,
    fifteenMinAgo
  );
}

function seedInitialData(): void {
  const now = new Date().toISOString();
  const oneHourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const thirtyMinAgo = new Date(Date.now() - 1800 * 1000).toISOString();
  const tenMinAgo = new Date(Date.now() - 600 * 1000).toISOString();

  const geoSeeds: Array<[string, string, string, string, string, number, number]> = [
    ['GEO-KHI', 'Sindh', 'Karachi Division', 'Karachi South', 'Karachi', 24.8607, 67.0011],
    ['GEO-HYD', 'Sindh', 'Hyderabad Division', 'Hyderabad', 'Hyderabad', 25.3960, 68.3578],
    ['GEO-SKR', 'Sindh', 'Sukkur Division', 'Sukkur', 'Sukkur', 27.7052, 68.8574],
    ['GEO-LHE', 'Punjab', 'Lahore Division', 'Lahore', 'Lahore', 31.5204, 74.3587],
    ['GEO-RWP', 'Punjab', 'Rawalpindi Division', 'Rawalpindi', 'Rawalpindi', 33.5651, 73.0169],
    ['GEO-FSD', 'Punjab', 'Faisalabad Division', 'Faisalabad', 'Faisalabad', 31.4504, 73.1350],
    ['GEO-MUX', 'Punjab', 'Multan Division', 'Multan', 'Multan', 30.1575, 71.5249],
    ['GEO-GUJ', 'Punjab', 'Gujranwala Division', 'Gujranwala', 'Gujranwala', 32.1877, 74.1945],
    ['GEO-SKT', 'Punjab', 'Gujranwala Division', 'Sialkot', 'Sialkot', 32.4945, 74.5229],
    ['GEO-BWP', 'Punjab', 'Bahawalpur Division', 'Bahawalpur', 'Bahawalpur', 29.3544, 71.6911],
    ['GEO-ISB', 'Islamabad Capital Territory', 'ICT', 'Islamabad', 'Islamabad', 33.6844, 73.0479],
    ['GEO-PEW', 'Khyber Pakhtunkhwa', 'Peshawar Division', 'Peshawar', 'Peshawar', 34.0151, 71.5249],
    ['GEO-ATD', 'Khyber Pakhtunkhwa', 'Hazara Division', 'Abbottabad', 'Abbottabad', 34.1688, 73.2215],
    ['GEO-UET', 'Balochistan', 'Quetta Division', 'Quetta', 'Quetta', 30.1798, 66.9750],
    ['GEO-GWD', 'Balochistan', 'Makran Division', 'Gwadar', 'Gwadar', 25.1264, 62.3225],
    ['GEO-GIL', 'Gilgit-Baltistan', 'Gilgit Division', 'Gilgit', 'Gilgit', 35.9208, 74.3089],
    ['GEO-MZD', 'Azad Jammu and Kashmir', 'Muzaffarabad Division', 'Muzaffarabad', 'Muzaffarabad', 34.3700, 73.4711],
  ];

  const insertGeo = db.prepare(
    'INSERT INTO geo_regions (geo_id, country, province, division, district, city, latitude, longitude) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  for (const g of geoSeeds) {
    insertGeo.run(g[0], 'Pakistan', g[1], g[2], g[3], g[4], g[5], g[6]);
  }

  // Clearly labeled fictional/sandbox stations (do NOT invent official partnerships or phone numbers)
  const stationSeeds = [
    ['STN-KHI-01', '[DEMO] Karachi Central Fire & Rescue Sandbox Station', 'Sindh', 'Karachi Division', 'Karachi South', 'Karachi', 'Sandbox Demo District, Karachi South (Admin Verification Required)', 24.8546, 67.0152, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-LHE-01', '[DEMO] Lahore Gulberg Sandbox Fire Station', 'Punjab', 'Lahore Division', 'Lahore', 'Lahore', 'Sandbox Demo Zone, Gulberg, Lahore (Admin Verification Required)', 31.5105, 74.3441, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-ISB-01', '[DEMO] Islamabad F-6 Sandbox Rescue Station', 'Islamabad Capital Territory', 'ICT', 'Islamabad', 'Islamabad', 'Sandbox Demo Sector F-6, Islamabad (Admin Verification Required)', 33.7294, 73.0764, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-PEW-01', '[DEMO] Peshawar Saddar Sandbox Fire Station', 'Khyber Pakhtunkhwa', 'Peshawar Division', 'Peshawar', 'Peshawar', 'Sandbox Demo Zone, Saddar, Peshawar (Admin Verification Required)', 34.0044, 71.5453, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-UET-01', '[DEMO] Quetta Zarghoon Sandbox Fire Station', 'Balochistan', 'Quetta Division', 'Quetta', 'Quetta', 'Sandbox Demo Zone, Quetta (Admin Verification Required)', 30.1912, 67.0021, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-MUX-01', '[DEMO] Multan Cantt Sandbox Fire Station', 'Punjab', 'Multan Division', 'Multan', 'Multan', 'Sandbox Demo Zone, Multan (Admin Verification Required)', 30.1864, 71.4712, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-FSD-01', '[DEMO] Faisalabad Civil Lines Sandbox Station', 'Punjab', 'Faisalabad Division', 'Faisalabad', 'Faisalabad', 'Sandbox Demo Zone, Faisalabad (Admin Verification Required)', 31.4187, 73.0791, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'LIMITED'],
    ['STN-GIL-01', '[DEMO] Gilgit City Sandbox Rescue Station', 'Gilgit-Baltistan', 'Gilgit Division', 'Gilgit', 'Gilgit', 'Sandbox Demo Zone, Gilgit (Admin Verification Required)', 35.9182, 74.3125, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-MZD-01', '[DEMO] Muzaffarabad Sandbox Rescue Station', 'Azad Jammu and Kashmir', 'Muzaffarabad Division', 'Muzaffarabad', 'Muzaffarabad', 'Sandbox Demo Zone, Muzaffarabad (Admin Verification Required)', 34.3652, 73.4758, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
    ['STN-GWD-01', '[DEMO] Gwadar Port Zone Sandbox Fire Post', 'Balochistan', 'Makran Division', 'Gwadar', 'Gwadar', 'Sandbox Demo Zone, Gwadar (Admin Verification Required)', 25.1216, 62.3254, 'Unverified — Dial 1122 / 16 directly in real emergency', 'DEMO_SANDBOX', 'OPERATIONAL'],
  ];

  const insertStation = db.prepare(
    'INSERT INTO fire_stations (station_id, station_name, province, division, district, city, address, latitude, longitude, official_phone, verification_status, operational_status, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)'
  );
  for (const s of stationSeeds) {
    insertStation.run(...s, now);
  }

  // Demo users (password hashes only for demo accounts; admin uses first-run claim or env passcode)
  const demoPassHash = hashPassword('DemoSandbox!2026');
  const insertUser = db.prepare(
    'INSERT INTO users (user_id, name, phone, email, password_hash, role, station_id, preferred_language, account_status, mfa_enabled, mfa_code, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertUser.run('USR-CIT-DEMO', 'Amina Tariq [Demo Citizen]', '+92-300-0000001', 'citizen.demo@pfr.sandbox', demoPassHash, 'citizen', null, 'en', 'ACTIVE', 0, null, 1, now);
  insertUser.run('USR-FF-KHI', 'Capt. Bilal Ahmed [Demo Firefighter]', '+92-300-0000002', 'firefighter.khi@pfr.sandbox', demoPassHash, 'firefighter', 'STN-KHI-01', 'en', 'ACTIVE', 0, null, 1, now);
  insertUser.run('USR-FF-LHE', 'Lt. Sanaullah Khan [Demo Firefighter]', '+92-300-0000003', 'firefighter.lhe@pfr.sandbox', demoPassHash, 'firefighter', 'STN-LHE-01', 'ur', 'ACTIVE', 0, null, 1, now);
  insertUser.run('USR-DSP-KHI', 'Dispatcher Hamza Raza [Demo Station]', '+92-300-0000004', 'dispatch.khi@pfr.sandbox', demoPassHash, 'station_dispatcher', 'STN-KHI-01', 'en', 'ACTIVE', 0, null, 1, now);
  insertUser.run('USR-DSP-ISB', 'Dispatcher Ayesha Siddiqui [Demo Station]', '+92-300-0000005', 'dispatch.isb@pfr.sandbox', demoPassHash, 'station_dispatcher', 'STN-ISB-01', 'en', 'ACTIVE', 0, null, 1, now);
  insertUser.run('USR-ADM-DEMO', 'National Command Reviewer [Demo Admin]', '+92-51-0000000', 'admin.demo@pfr.sandbox', demoPassHash, 'national_admin', null, 'en', 'ACTIVE', 1, '112200', 1, now);

  const engineSeeds: Array<[string, string, string, string, string, number | null, number | null, number, string | null]> = [
    ['ENG-KHI-01', 'STN-KHI-01', 'PFR-KHI-101 [DEMO]', 'Water Tender 4500L', 'DISPATCHED', 24.8582, 67.0188, 1, 'PFR-2026-000001'],
    ['ENG-KHI-02', 'STN-KHI-01', 'PFR-KHI-102 [DEMO]', 'Aerial Ladder 32m', 'AVAILABLE', 24.8546, 67.0152, 0, null],
    ['ENG-LHE-01', 'STN-LHE-01', 'PFR-LHE-201 [DEMO]', 'Water Bowser 8000L', 'AVAILABLE', 31.5105, 74.3441, 0, null],
    ['ENG-LHE-02', 'STN-LHE-01', 'PFR-LHE-202 [DEMO]', 'Rapid Intervention Vehicle', 'MAINTENANCE', null, null, 0, null],
    ['ENG-ISB-01', 'STN-ISB-01', 'PFR-ISB-301 [DEMO]', 'Foam & Rescue Tender', 'AVAILABLE', 33.7294, 73.0764, 0, null],
    ['ENG-PEW-01', 'STN-PEW-01', 'PFR-PEW-401 [DEMO]', 'Water Tender 4000L', 'AVAILABLE', 34.0044, 71.5453, 0, null],
    ['ENG-UET-01', 'STN-UET-01', 'PFR-UET-501 [DEMO]', 'All-Terrain Fire Unit', 'AVAILABLE', 30.1912, 67.0021, 0, null],
    ['ENG-MUX-01', 'STN-MUX-01', 'PFR-MUX-601 [DEMO]', 'Industrial Foam Unit', 'AVAILABLE', 30.1864, 71.4712, 0, null],
  ];

  const insertEngine = db.prepare(
    'INSERT INTO fire_engines (vehicle_id, station_id, vehicle_number, engine_type, availability, current_lat, current_lng, gps_authorized, gps_updated_at, assigned_incident_id, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
  );
  for (const e of engineSeeds) {
    insertEngine.run(e[0], e[1], e[2], e[3], e[4], e[5], e[6], e[7], e[7] ? now : null, e[8]);
  }

  const incidentSeeds = [
    [
      'PFR-2026-000001',
      'USR-CIT-DEMO',
      0,
      'Amina Tariq [Demo]',
      '+92-300-0000001',
      'Commercial building fire',
      'HIGH',
      '[DEMO INCIDENT] Electrical short-circuit smoke reported on 2nd floor textile showroom.',
      4,
      '[]',
      24.8615,
      67.0242,
      'Demo Commercial Block, Saddar, Karachi',
      'Sindh',
      'Karachi South',
      'Karachi',
      thirtyMinAgo,
      tenMinAgo,
      'TEAM ON THE WAY',
      null,
      0,
      null,
      null,
      'Demo Triage: High-severity commercial electrical fire in Saddar, Karachi; 4 occupants reported near exit.',
      1,
    ],
    [
      'PFR-2026-000002',
      null,
      1,
      null,
      null,
      'Warehouse fire',
      'CRITICAL',
      '[DEMO INCIDENT] Large storage godown fire near industrial road; heavy black smoke visible.',
      0,
      '[]',
      31.4982,
      74.3284,
      'Demo Industrial Road, Kot Lakhpat, Lahore',
      'Punjab',
      'Lahore',
      'Lahore',
      tenMinAgo,
      tenMinAgo,
      'ALERT RECEIVED',
      null,
      1,
      now,
      null,
      'Demo Triage: Critical warehouse blaze requiring multi-station foam support.',
      1,
    ],
    [
      'PFR-2026-000003',
      'USR-CIT-DEMO',
      0,
      'Amina Tariq [Demo]',
      '+92-300-0000001',
      'Electrical fire',
      'MEDIUM',
      '[DEMO INCIDENT] Transformer pole sparking adjacent to residential boundary wall.',
      0,
      '[]',
      33.7182,
      73.0685,
      'Demo Street 14, Sector F-7, Islamabad',
      'Islamabad Capital Territory',
      'Islamabad',
      'Islamabad',
      oneHourAgo,
      thirtyMinAgo,
      'INCIDENT RESOLVED',
      null,
      0,
      null,
      null,
      'Demo Triage: Contained utility transformer incident.',
      1,
    ],
  ];

  const insertIncident = db.prepare(
    `INSERT INTO incidents (
      incident_id, reporter_id, is_anonymous, reporter_name, reporter_phone,
      incident_type, severity, description, affected_people, media_json,
      latitude, longitude, address, province, district, city,
      created_at, updated_at, incident_status, cancellation_reason,
      escalated, escalated_at, duplicate_of, ai_summary, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const inc of incidentSeeds) {
    insertIncident.run(...inc);
  }

  db.prepare(
    `INSERT INTO dispatches (dispatch_id, incident_id, station_id, vehicle_id, firefighter_id, dispatcher_id, assigned_at, acknowledged_at, dispatched_at, arrival_at, resolved_at, dispatch_status, rejection_reason, completion_notes, rescued_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'DSP-DEMO-001',
    'PFR-2026-000001',
    'STN-KHI-01',
    'ENG-KHI-01',
    'USR-FF-KHI',
    'USR-DSP-KHI',
    thirtyMinAgo,
    thirtyMinAgo,
    tenMinAgo,
    null,
    null,
    'ON_WAY',
    null,
    null,
    null
  );

  db.prepare(
    `INSERT INTO dispatches (dispatch_id, incident_id, station_id, vehicle_id, firefighter_id, dispatcher_id, assigned_at, acknowledged_at, dispatched_at, arrival_at, resolved_at, dispatch_status, rejection_reason, completion_notes, rescued_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    'DSP-DEMO-002',
    'PFR-2026-000003',
    'STN-ISB-01',
    'ENG-ISB-01',
    null,
    'USR-DSP-ISB',
    oneHourAgo,
    oneHourAgo,
    oneHourAgo,
    thirtyMinAgo,
    thirtyMinAgo,
    'RESOLVED',
    null,
    '[DEMO] Area cordoned, power isolated, fire extinguished with dry chemical.',
    0
  );

  const insertNotif = db.prepare(
    'INSERT INTO notifications (notification_id, incident_id, recipient_id, recipient_label, channel, message, delivery_status, attempts, sent_at, is_simulated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  insertNotif.run(
    'NTF-DEMO-001',
    'PFR-2026-000001',
    'STN-KHI-01',
    'Karachi Central Sandbox Station',
    'WEB_DASHBOARD',
    'URGENT FIRE EMERGENCY | ID: PFR-2026-000001 | Severity: HIGH | Saddar, Karachi',
    'DELIVERED',
    1,
    thirtyMinAgo,
    1
  );
  insertNotif.run(
    'NTF-DEMO-002',
    'PFR-2026-000002',
    'STN-LHE-01',
    'Lahore Gulberg Sandbox Station',
    'SMS_GATEWAY',
    'ESCALATED FIRE ALERT | ID: PFR-2026-000002 | Severity: CRITICAL | Kot Lakhpat, Lahore',
    'SIMULATED_SANDBOX',
    2,
    now,
    1
  );

  db.prepare(
    'INSERT INTO audit_logs (log_id, actor_id, actor_role, action, timestamp, relevant_record, details) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'AUD-DEMO-001',
    'USR-DSP-KHI',
    'station_dispatcher',
    'DISPATCH_ASSIGNED',
    tenMinAgo,
    'PFR-2026-000001',
    'Assigned ENG-KHI-01 and Capt. Bilal Ahmed [Demo Firefighter]'
  );

  // Sample hospital guidance entries clearly marked as demo records
  const hospitalSeeds: Array<[string, string, string, string, number, number, string]> = [
    ['HSP-KHI-01', '[DEMO] Karachi Burn & Trauma Reference Point', 'Karachi', 'Sindh', 24.8590, 67.0110, 'Sample GIS marker — verify official hospital contact via 1122 before transport'],
    ['HSP-LHE-01', '[DEMO] Lahore Emergency Burns Reference Point', 'Lahore', 'Punjab', 31.5150, 74.3310, 'Sample GIS marker — verify official hospital contact via 1122 before transport'],
    ['HSP-ISB-01', '[DEMO] Islamabad Trauma Reference Point', 'Islamabad', 'Islamabad Capital Territory', 33.7020, 73.0550, 'Sample GIS marker — verify official hospital contact via 1122 before transport'],
    ['HSP-PEW-01', '[DEMO] Peshawar Emergency Burns Reference Point', 'Peshawar', 'Khyber Pakhtunkhwa', 34.0065, 71.5512, 'Sample GIS marker — verify official hospital contact via 1122 before transport'],
  ];

  // Fix hospitals table schema cleanly if needed
  db.exec(`DROP TABLE IF EXISTS hospitals;
    CREATE TABLE hospitals (
      hospital_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      emergency_note TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 1
    );`);

  const insertHospital = db.prepare(
    'INSERT INTO hospitals (hospital_id, name, city, province, latitude, longitude, emergency_note, is_demo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
  );
  for (const h of hospitalSeeds) {
    insertHospital.run(...h);
  }

  db.prepare('INSERT OR IGNORE INTO system_config (key, value) VALUES (?, ?)').run(
    'escalation_threshold_seconds',
    process.env.ESCALATION_THRESHOLD_SECONDS || '120'
  );
}
