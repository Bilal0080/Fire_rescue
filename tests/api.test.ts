import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { initDatabase } from '../src/server/db.ts';
import { registerApiRoutes } from '../src/server/routes.ts';

let server: http.Server;
let baseUrl: string;

test.before(async () => {
  initDatabase();
  const app = express();
  app.use(express.json());
  registerApiRoutes(app, () => {}, () => 0);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr !== 'string') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('Health endpoint returns OPERATIONAL status', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { status: string; stations_indexed: number };
  assert.equal(body.status, 'OPERATIONAL');
  assert.ok(body.stations_indexed >= 10);
});

test('SOS creation sets truthful ALERT RECEIVED status and masks PII publicly', async () => {
  const createRes = await fetch(`${baseUrl}/api/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      incident_type: 'Residential building fire',
      severity: 'HIGH',
      description: 'Automated test kitchen smoke alert',
      latitude: 33.71,
      longitude: 73.06,
      address: 'Test Sector F-6, Islamabad',
      province: 'Islamabad Capital Territory',
      district: 'Islamabad',
      city: 'Islamabad',
      is_anonymous: false,
      reporter_name: 'Private Citizen Name',
      reporter_phone: '+92-300-1234567',
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { incident: { incident_id: string; incident_status: string } };
  assert.equal(created.incident.incident_status, 'ALERT RECEIVED');

  const publicRes = await fetch(`${baseUrl}/api/incidents/${created.incident.incident_id}`);
  assert.equal(publicRes.status, 200);
  const publicBody = (await publicRes.json()) as {
    incident: { reporter_name: string | null; reporter_phone: string | null };
  };
  assert.equal(publicBody.incident.reporter_name, null);
  assert.equal(publicBody.incident.reporter_phone, null);
});

test('Protected dispatcher acknowledgment enforces RBAC and transitions state', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/incidents/PFR-2026-000001/acknowledge`, { method: 'POST' });
  assert.equal(unauthRes.status, 401);

  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'station_dispatcher' }),
  });
  assert.equal(loginRes.status, 200);
  const { token } = (await loginRes.json()) as { token: string };

  const ackRes = await fetch(`${baseUrl}/api/incidents/PFR-2026-000002/acknowledge`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(ackRes.status, 200);
  const ackBody = (await ackRes.json()) as { incident: { incident_status: string } };
  assert.equal(ackBody.incident.incident_status, 'DISPATCHER ACKNOWLEDGED');
});

test('Rescue drone instruction detects human lives, suppresses fire, and marks life saved', async () => {
  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'station_dispatcher' }),
  });
  const { token } = (await loginRes.json()) as { token: string };

  const instructRes = await fetch(`${baseUrl}/api/drones/DRN-LHE-01/instruct`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      incident_id: 'PFR-2026-000002',
      instruction: 'DROP_SUPPRESSANT_AND_RESCUE',
      instruction_note: 'Immediate aerial suppression and thermal life scan',
    }),
  });
  assert.equal(instructRes.status, 200);
  const instructed = (await instructRes.json()) as {
    drone: {
      status: string;
      detected_humans: Array<{ id: string; status: string }>;
      fire_intensity_pct: number;
    };
  };
  assert.equal(instructed.drone.status, 'SAVING_LIVES');
  assert.ok(instructed.drone.detected_humans.length >= 2);
  assert.ok(instructed.drone.fire_intensity_pct > 0);

  const suppressRes = await fetch(`${baseUrl}/api/drones/DRN-LHE-01/progress`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'ENGAGE_FIRE_SUPPRESSION' }),
  });
  assert.equal(suppressRes.status, 200);
  const suppressed = (await suppressRes.json()) as { drone: { fire_intensity_pct: number } };
  assert.ok(suppressed.drone.fire_intensity_pct < instructed.drone.fire_intensity_pct);

  const saveRes = await fetch(`${baseUrl}/api/drones/DRN-LHE-01/progress`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'SAVE_HUMAN_LIFE',
      human_id: instructed.drone.detected_humans[0].id,
    }),
  });
  assert.equal(saveRes.status, 200);
  const saved = (await saveRes.json()) as { drone: { lives_saved_count: number } };
  assert.equal(saved.drone.lives_saved_count, 1);
});

test('Complaint filing masks PII publicly and enforces dispatcher RBAC on updates', async () => {
  const createRes = await fetch(`${baseUrl}/api/complaints`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      incident_id: 'PFR-2026-000002',
      category: 'RESPONSE_DELAY',
      priority: 'HIGH',
      city: 'Lahore',
      province: 'Punjab',
      subject: 'Automated test delay grievance',
      description: 'Detailed complaint description for automated test coverage.',
      is_anonymous: false,
      complainant_name: 'Private Complainant',
      complainant_phone: '+92-300-7654321',
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { complaint: { complaint_id: string; status: string } };
  assert.match(created.complaint.complaint_id, /^CMP-/);
  assert.equal(created.complaint.status, 'OPEN');

  const publicListRes = await fetch(`${baseUrl}/api/complaints?complaint_id=${created.complaint.complaint_id}`);
  assert.equal(publicListRes.status, 200);
  const publicList = (await publicListRes.json()) as {
    complaints: Array<{ complainant_name: string | null; complainant_phone: string | null }>;
  };
  assert.equal(publicList.complaints[0].complainant_name, null);
  assert.equal(publicList.complaints[0].complainant_phone, null);

  const unauthPatch = await fetch(`${baseUrl}/api/complaints/${created.complaint.complaint_id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'RESOLVED' }),
  });
  assert.equal(unauthPatch.status, 401);

  const loginRes = await fetch(`${baseUrl}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role: 'station_dispatcher' }),
  });
  const { token } = (await loginRes.json()) as { token: string };

  const authPatch = await fetch(`${baseUrl}/api/complaints/${created.complaint.complaint_id}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      status: 'RESOLVED',
      resolution_notes: 'Engine assigned and complainant updated.',
    }),
  });
  assert.equal(authPatch.status, 200);
  const resolved = (await authPatch.json()) as { complaint: { status: string; complainant_name: string | null } };
  assert.equal(resolved.complaint.status, 'RESOLVED');
  assert.equal(resolved.complaint.complainant_name, 'Private Complainant');

  const emptyAgentRes = await fetch(`${baseUrl}/api/agent/complaint`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages: [] }),
  });
  assert.equal(emptyAgentRes.status, 400);
});
