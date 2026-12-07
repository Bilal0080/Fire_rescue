export type UserRole = 'citizen' | 'firefighter' | 'station_dispatcher' | 'national_admin';

export type Language = 'en' | 'ur';

export type IncidentStatus =
  | 'REPORT SUBMITTED'
  | 'ALERT RECEIVED'
  | 'DISPATCHER ACKNOWLEDGED'
  | 'FIRE STATION ASSIGNED'
  | 'FIRE ENGINE DISPATCHED'
  | 'TEAM ON THE WAY'
  | 'ARRIVED AT LOCATION'
  | 'FIRE UNDER CONTROL'
  | 'INCIDENT RESOLVED'
  | 'CANCELLED';

export const INCIDENT_STATUS_ORDER: IncidentStatus[] = [
  'REPORT SUBMITTED',
  'ALERT RECEIVED',
  'DISPATCHER ACKNOWLEDGED',
  'FIRE STATION ASSIGNED',
  'FIRE ENGINE DISPATCHED',
  'TEAM ON THE WAY',
  'ARRIVED AT LOCATION',
  'FIRE UNDER CONTROL',
  'INCIDENT RESOLVED',
];

export type IncidentType =
  | 'Residential building fire'
  | 'Commercial building fire'
  | 'Industrial fire'
  | 'Factory fire'
  | 'Electrical fire'
  | 'Vehicle fire'
  | 'Forest fire'
  | 'Market fire'
  | 'Gas-related fire'
  | 'Warehouse fire'
  | 'Other emergency';

export const INCIDENT_TYPES: IncidentType[] = [
  'Residential building fire',
  'Commercial building fire',
  'Industrial fire',
  'Factory fire',
  'Electrical fire',
  'Vehicle fire',
  'Forest fire',
  'Market fire',
  'Gas-related fire',
  'Warehouse fire',
  'Other emergency',
];

export type Severity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ProvinceName =
  | 'Sindh'
  | 'Punjab'
  | 'Khyber Pakhtunkhwa'
  | 'Balochistan'
  | 'Islamabad Capital Territory'
  | 'Gilgit-Baltistan'
  | 'Azad Jammu and Kashmir';

export const PAKISTAN_PROVINCES: ProvinceName[] = [
  'Sindh',
  'Punjab',
  'Khyber Pakhtunkhwa',
  'Balochistan',
  'Islamabad Capital Territory',
  'Gilgit-Baltistan',
  'Azad Jammu and Kashmir',
];

export interface AuthUser {
  user_id: string;
  name: string;
  phone: string;
  email: string;
  role: UserRole;
  station_id: string | null;
  preferred_language: Language;
  account_status: 'ACTIVE' | 'SUSPENDED';
  mfa_enabled: boolean;
  is_demo: boolean;
}

export interface GeoRegion {
  geo_id: string;
  country: string;
  province: ProvinceName;
  division: string;
  district: string;
  city: string;
  latitude: number;
  longitude: number;
}

export interface FireStation {
  station_id: string;
  station_name: string;
  province: ProvinceName;
  division: string;
  district: string;
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  official_phone: string;
  verification_status: 'VERIFIED' | 'PENDING_VERIFICATION' | 'DEMO_SANDBOX' | 'SUSPENDED';
  operational_status: 'OPERATIONAL' | 'LIMITED' | 'OFFLINE';
  is_demo: boolean;
  distance_km?: number;
}

export interface FireEngine {
  vehicle_id: string;
  station_id: string;
  vehicle_number: string;
  engine_type: string;
  availability: 'AVAILABLE' | 'DISPATCHED' | 'MAINTENANCE' | 'OFF_DUTY';
  current_lat: number | null;
  current_lng: number | null;
  gps_authorized: boolean;
  gps_updated_at: string | null;
  assigned_incident_id: string | null;
  is_demo: boolean;
}

export interface IncidentMediaItem {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
}

export interface Incident {
  incident_id: string;
  reporter_id: string | null;
  is_anonymous: boolean;
  reporter_name?: string | null;
  reporter_phone?: string | null;
  incident_type: IncidentType;
  severity: Severity;
  description: string;
  affected_people: number | null;
  media_items: IncidentMediaItem[];
  latitude: number;
  longitude: number;
  address: string;
  province: string;
  district: string;
  city: string;
  created_at: string;
  updated_at: string;
  incident_status: IncidentStatus;
  cancellation_reason: string | null;
  escalated: boolean;
  escalated_at: string | null;
  duplicate_of: string | null;
  ai_summary: string | null;
  is_demo: boolean;
  assigned_station_name?: string | null;
  assigned_station_id?: string | null;
  assigned_vehicle_id?: string | null;
  assigned_vehicle_number?: string | null;
  dispatch_status?: string | null;
}

export interface DispatchRecord {
  dispatch_id: string;
  incident_id: string;
  station_id: string;
  vehicle_id: string | null;
  firefighter_id: string | null;
  dispatcher_id: string | null;
  assigned_at: string;
  acknowledged_at: string | null;
  dispatched_at: string | null;
  arrival_at: string | null;
  resolved_at: string | null;
  dispatch_status: 'ASSIGNED' | 'ACCEPTED' | 'REJECTED' | 'DISPATCHED' | 'ON_WAY' | 'ARRIVED' | 'UNDER_CONTROL' | 'RESOLVED';
  rejection_reason: string | null;
  completion_notes: string | null;
  rescued_count: number | null;
  station_name?: string;
  vehicle_number?: string;
  firefighter_name?: string;
}

export interface NotificationLog {
  notification_id: string;
  incident_id: string;
  recipient_id: string;
  recipient_label: string;
  channel: 'WEB_DASHBOARD' | 'FCM_PUSH' | 'SMS_GATEWAY' | 'EMAIL' | 'AGENCY_WEBHOOK';
  message: string;
  delivery_status: 'SENT' | 'DELIVERED' | 'FAILED' | 'SIMULATED_SANDBOX';
  attempts: number;
  sent_at: string;
  is_simulated: boolean;
}

export interface AuditLog {
  log_id: string;
  actor_id: string;
  actor_role: string;
  action: string;
  timestamp: string;
  relevant_record: string;
  details: string;
}

export interface HospitalRecord {
  hospital_id: string;
  name: string;
  city: string;
  province: string;
  latitude: number;
  longitude: number;
  emergency_note: string;
  is_demo: boolean;
  distance_km?: number;
}

export interface AnalyticsSummary {
  total_incidents: number;
  active_emergencies: number;
  resolved_incidents: number;
  cancelled_incidents: number;
  escalated_incidents: number;
  available_engines: number;
  total_engines: number;
  operational_stations: number;
  avg_acknowledgment_sec: number;
  avg_dispatch_sec: number;
  avg_arrival_sec: number;
  by_province: Array<{ province: string; count: number }>;
  by_city: Array<{ city: string; count: number }>;
  by_severity: Array<{ severity: string; count: number }>;
  by_status: Array<{ status: string; count: number }>;
  station_workload: Array<{ station_id: string; station_name: string; city: string; active_count: number; total_count: number }>;
}

export type DroneInstruction =
  | 'SUPPRESS_FIRE'
  | 'THERMAL_RESCUE_SCAN'
  | 'DROP_SUPPRESSANT_AND_RESCUE'
  | 'EVACUATION_VOICE_BROADCAST'
  | 'RETURN_TO_BASE';

export type DroneStatus =
  | 'STANDBY'
  | 'LAUNCHED'
  | 'SUPPRESSING_FIRE'
  | 'SAVING_LIVES'
  | 'RETURNING'
  | 'MAINTENANCE';

export interface DetectedHumanLife {
  id: string;
  label: string;
  lat: number;
  lng: number;
  status: 'DETECTED_AT_RISK' | 'GUIDED_TO_SAFETY' | 'SAVED_BY_RESCUE';
  confidence: string;
}

export interface RescueDrone {
  drone_id: string;
  station_id: string;
  callsign: string;
  drone_type: string;
  status: DroneStatus;
  battery_pct: number;
  suppressant_load_pct: number;
  altitude_m: number;
  current_lat: number | null;
  current_lng: number | null;
  assigned_incident_id: string | null;
  current_instruction: DroneInstruction | null;
  instruction_note: string | null;
  detected_humans: DetectedHumanLife[];
  lives_saved_count: number;
  fire_intensity_pct: number;
  is_demo: boolean;
  updated_at: string;
}

export type ComplaintCategory =
  | 'RESPONSE_DELAY'
  | 'FIRE_HAZARD_VIOLATION'
  | 'DISPATCH_CONDUCT'
  | 'EQUIPMENT_OR_HYDRANT'
  | 'FALSE_STATUS_DISPUTE'
  | 'GENERAL_GRIEVANCE';

export type ComplaintPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export type ComplaintStatus = 'OPEN' | 'UNDER_REVIEW' | 'ESCALATED' | 'RESOLVED' | 'DISMISSED';

export interface ComplaintRecord {
  complaint_id: string;
  incident_id: string | null;
  complainant_name: string | null;
  complainant_phone: string | null;
  is_anonymous: boolean;
  city: string;
  province: string;
  category: ComplaintCategory;
  priority: ComplaintPriority;
  subject: string;
  description: string;
  status: ComplaintStatus;
  resolution_notes: string | null;
  ai_triage_summary: string | null;
  assigned_station_id: string | null;
  assigned_station_name?: string | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface AgentChatMessage {
  role: 'user' | 'assistant';
  text: string;
  actions?: Array<{
    tool: string;
    summary: string;
  }>;
  complaintId?: string;
  incidentId?: string;
  timestamp: string;
}

export interface OfflineDraft {
  draft_id: string;
  created_at: string;
  payload: {
    incident_type: IncidentType;
    severity: Severity;
    description: string;
    latitude: number;
    longitude: number;
    address: string;
    city: string;
    district: string;
    province: string;
    affected_people: number | null;
    is_anonymous: boolean;
    reporter_name?: string;
    reporter_phone?: string;
  };
}
