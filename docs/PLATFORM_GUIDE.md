# Pakistan Fire Rescue — Architecture, API, Security & Agency Integration Guide

## 1. REST API & WebSocket Reference
- `GET /api/health` — Operational readiness probe (DB, WebSocket count, AI availability).
- `POST /api/auth/login` | `POST /api/auth/register` | `POST /api/auth/admin-bootstrap` | `POST /api/auth/demo-login`
- `GET /api/geo` | `POST /api/geo` (National Admin)
- `GET /api/stations` (`?lat=&lng=&province=&city=`) | `POST /api/stations` | `PATCH /api/stations/:id`
- `GET /api/hospitals` (`?lat=&lng=`)
- `GET /api/engines` | `POST /api/engines` | `PATCH /api/engines/:id` (Authorized live GPS updates)
- `GET /api/incidents` | `GET /api/incidents/:id` | `POST /api/incidents` (SOS submission)
- `POST /api/incidents/:id/cancel` | `/acknowledge` | `/assign` | `/escalate` | `/status`
- `GET /api/dispatches` | `POST /api/dispatches/:id/respond` (Accept/Reject with mandatory reason)
- `GET /api/notifications` | `POST /api/notifications/:id/retry`
- `GET /api/analytics` | `GET /api/audit-logs` | `GET /api/users` | `PATCH /api/users/:id`
- `POST /api/ai/analyze-report` | `POST /api/ai/triage/:id`
- `WS /ws` — Real-time events: `incident:created`, `incident:updated`, `dispatch:updated`, `vehicle:location`, `station:updated`, `escalation:triggered`.

## 2. Security, Privacy & Pakistani Regulatory Alignment
- Passwords hashed via `crypto.scryptSync` with 16-byte per-user salts and constant-time comparison.
- Session tokens signed with HMAC-SHA256 and held strictly in client memory (`Authorization: Bearer`).
- National Admin accounts enforce Multi-Factor Authentication (MFA).
- Citizen PII (reporter name, phone, user ID) is stripped from public/unauthenticated `GET /api/incidents` responses; anonymous SOS reports store zero reporter identifiers.
- Live vehicle GPS coordinates are gated behind authenticated operational roles (`firefighter`, `station_dispatcher`, `national_admin`) or active tracked incident authorization.
- Rate limiting protects SOS submission, authentication, and AI triage routes against abuse.
- Immutable `audit_logs` record every acknowledgment, assignment, rejection, escalation, station verification, and permission change.

## 3. Authorized Pakistani Emergency Agency Integration Guide
1. **No False Dispatch Claims**: The platform distinguishes `ALERT RECEIVED` (app backend) from `DISPATCHER ACKNOWLEDGED` and `FIRE ENGINE DISPATCHED` (human-confirmed agency dispatch).
2. **Official Onboarding Workflow**:
   - Sign a Memorandum of Understanding (MoU) with provincial emergency services (e.g., Rescue 1122 Punjab/KP/Sindh/Balochistan, CDA Directorate of Emergency & Disaster Management, KMC Fire Brigade).
   - Register verified stations in the **National Admin Dashboard** (`Stations & Geography`) with official coordinates and verified landline/dispatch numbers.
   - Configure `AGENCY_DISPATCH_WEBHOOK_URL` and `SMS_GATEWAY_WEBHOOK_URL` in environment secrets for signed webhook and SMS escalation.
3. **Deployment**:
   - Run `npm install && npm run build && npm start` or deploy via `docker compose up -d --build`.
