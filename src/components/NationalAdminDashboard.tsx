import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  Download,
  FileText,
  Globe2,
  Plus,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import {
  PAKISTAN_PROVINCES,
  type AnalyticsSummary,
  type AuditLog,
  type AuthUser,
  type ComplaintRecord,
  type FireEngine,
  type FireStation,
  type GeoRegion,
  type Incident,
  type NotificationLog,
  type ProvinceName,
  type RescueDrone,
  type UserRole,
} from '../types/pfr.ts';
import { ComplaintResolutionPanel } from './ComplaintResolutionPanel.tsx';
import { LiveGISMap } from './LiveGISMap.tsx';

interface NationalAdminDashboardProps {
  currentUser: AuthUser | null;
  incidents: Incident[];
  stations: FireStation[];
  engines: FireEngine[];
  drones: RescueDrone[];
  complaints: ComplaintRecord[];
  regions: GeoRegion[];
  onRequestAuth: () => void;
  onRefreshData: () => void;
}

export const NationalAdminDashboard: React.FC<NationalAdminDashboardProps> = ({
  currentUser,
  incidents,
  stations,
  engines,
  drones,
  complaints,
  regions,
  onRequestAuth,
  onRefreshData,
}) => {
  const [subTab, setSubTab] = useState<'analytics' | 'stations' | 'users' | 'complaints' | 'logs'>('analytics');
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [health, setHealth] = useState<{ status: string; database: string; websocket_clients: number; ai_assistant_available: boolean } | null>(null);
  const [notifications, setNotifications] = useState<NotificationLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [provinceFilter, setProvinceFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Register new Fire Station form
  const [stName, setStName] = useState('');
  const [stProvince, setStProvince] = useState<ProvinceName>('Punjab');
  const [stDivision, setStDivision] = useState('');
  const [stDistrict, setStDistrict] = useState('');
  const [stCity, setStCity] = useState('');
  const [stAddress, setStAddress] = useState('');
  const [stPhone, setStPhone] = useState('');
  const [stLat, setStLat] = useState('31.5204');
  const [stLng, setStLng] = useState('74.3587');

  // Add Geo Region form
  const [geoCity, setGeoCity] = useState('');
  const [geoDistrict, setGeoDistrict] = useState('');
  const [geoDivision, setGeoDivision] = useState('');
  const [geoProvince, setGeoProvince] = useState<ProvinceName>('Sindh');
  const [geoLat, setGeoLat] = useState('25.3960');
  const [geoLng, setGeoLng] = useState('68.3578');

  const isAdmin = currentUser?.role === 'national_admin';

  const loadAdminData = async () => {
    if (!isAdmin) return;
    try {
      const params = new URLSearchParams();
      if (provinceFilter) params.set('province', provinceFilter);
      if (severityFilter) params.set('severity', severityFilter);

      const [anRes, healthRes, ntfRes, audRes, usrRes] = await Promise.all([
        apiFetch<AnalyticsSummary>(`/api/analytics?${params.toString()}`),
        apiFetch<{ status: string; database: string; websocket_clients: number; ai_assistant_available: boolean }>('/api/health'),
        apiFetch<{ notifications: NotificationLog[] }>('/api/notifications'),
        apiFetch<{ logs: AuditLog[] }>('/api/audit-logs'),
        apiFetch<{ users: AuthUser[] }>('/api/users'),
      ]);
      setAnalytics(anRes);
      setHealth(healthRes);
      setNotifications(ntfRes.notifications);
      setAuditLogs(audRes.logs);
      setUsers(usrRes.users);
    } catch {
      // ignore transient errors
    }
  };

  useEffect(() => {
    loadAdminData();
  }, [isAdmin, provinceFilter, severityFilter, incidents]);

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-8 text-center space-y-4">
        <Shield className="w-10 h-10 text-[#E52323] mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          National Command &amp; Admin Dashboard
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto">
          Multi-factor authenticated National Admin access is required to manage fire station verification, provincial analytics, user permissions, and audit trails.
        </p>
        <button
          type="button"
          onClick={onRequestAuth}
          className="px-5 py-2.5 rounded-xl bg-[#E52323] text-white text-sm font-semibold hover:bg-red-700"
        >
          Sign In with National Admin MFA
        </button>
      </div>
    );
  }

  const handleRegisterStation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/stations', {
        method: 'POST',
        body: JSON.stringify({
          station_name: stName,
          province: stProvince,
          division: stDivision || stDistrict,
          district: stDistrict,
          city: stCity,
          address: stAddress,
          official_phone: stPhone,
          latitude: Number(stLat),
          longitude: Number(stLng),
          verification_status: 'VERIFIED',
          operational_status: 'OPERATIONAL',
        }),
      });
      setStName('');
      setStAddress('');
      setStPhone('');
      setFeedback('Fire station registered and verified.');
      onRefreshData();
      loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Station registration failed.');
    }
  };

  const handleStationUpdate = async (
    stationId: string,
    patch: Partial<Pick<FireStation, 'verification_status' | 'operational_status'>>
  ) => {
    try {
      await apiFetch(`/api/stations/${stationId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onRefreshData();
      loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to update station.');
    }
  };

  const handleAddGeo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/geo', {
        method: 'POST',
        body: JSON.stringify({
          province: geoProvince,
          division: geoDivision || geoDistrict,
          district: geoDistrict,
          city: geoCity,
          latitude: Number(geoLat),
          longitude: Number(geoLng),
        }),
      });
      setGeoCity('');
      setGeoDistrict('');
      setGeoDivision('');
      setFeedback('Added city/district to Pakistan Geographical Hierarchy.');
      onRefreshData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to add region.');
    }
  };

  const handleUserUpdate = async (userId: string, patch: { role?: UserRole; account_status?: 'ACTIVE' | 'SUSPENDED' }) => {
    try {
      await apiFetch(`/api/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'User update failed.');
    }
  };

  const handleRetryNotification = async (notificationId: string) => {
    try {
      await apiFetch(`/api/notifications/${notificationId}/retry`, { method: 'POST' });
      loadAdminData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Retry failed.');
    }
  };

  const exportCsvReport = () => {
    const header = ['incident_id', 'type', 'severity', 'status', 'city', 'province', 'created_at', 'escalated'];
    const lines = [
      header.join(','),
      ...incidents.map((i) =>
        [
          i.incident_id,
          `"${i.incident_type}"`,
          i.severity,
          `"${i.incident_status}"`,
          `"${i.city}"`,
          `"${i.province}"`,
          i.created_at,
          i.escalated,
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `pakistan-fire-rescue-report-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {[
          ['Total Fires', analytics?.total_incidents ?? incidents.length],
          ['Active Alerts', analytics?.active_emergencies ?? 0],
          ['Resolved', analytics?.resolved_incidents ?? 0],
          ['Lives Saved (UAV)', drones.reduce((sum, d) => sum + d.lives_saved_count, 0)],
          ['Available Engines', `${analytics?.available_engines ?? 0}/${analytics?.total_engines ?? engines.length}`],
          ['Avg Ack Time', `${analytics?.avg_acknowledgment_sec ?? 0}s`],
          ['Avg Arrival', `${analytics?.avg_arrival_sec ?? 0}s`],
        ].map(([label, val]) => (
          <div
            key={String(label)}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
              {val}
            </div>
          </div>
        ))}
      </div>

      {/* System Availability & Sub-navigation */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
          {[
            ['analytics', 'Analytics & Map', BarChart3],
            ['stations', 'Stations & Geography', Building2],
            ['users', 'Responders & Access', Users],
            ['complaints', `Complaints (${complaints.length})`, Shield],
            ['logs', 'Notifications & Audit', FileText],
          ].map(([id, label, Icon]) => {
            const TypedIcon = Icon as React.ComponentType<{ className?: string }>;
            return (
              <button
                key={String(id)}
                type="button"
                onClick={() => setSubTab(id as typeof subTab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  subTab === id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <TypedIcon className="w-3.5 h-3.5" />
                {String(label)}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
          <span className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-emerald-600" />
            API: <strong>{health?.status || 'OPERATIONAL'}</strong> · WS Clients: <strong className="font-mono">{health?.websocket_clients ?? 0}</strong>
          </span>
          <button
            type="button"
            onClick={exportCsvReport}
            className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#101B2D] text-white flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {subTab === 'analytics' && (
        <div className="space-y-6">
          <LiveGISMap
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            regions={regions}
            heightClass="h-[400px]"
          />

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={provinceFilter}
              onChange={(e) => setProvinceFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]"
            >
              <option value="">All Provinces</option>
              {PAKISTAN_PROVINCES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#101B2D]"
            >
              <option value="">All Severities</option>
              <option value="CRITICAL">CRITICAL</option>
              <option value="HIGH">HIGH</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="LOW">LOW</option>
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Incidents by Province &amp; City</h3>
              <div className="space-y-2.5">
                {(analytics?.by_province || []).map((row) => {
                  const pct = Math.max(8, Math.round((row.count / Math.max(1, analytics?.total_incidents || 1)) * 100));
                  return (
                    <div key={row.province} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span>{row.province}</span>
                        <span className="font-mono font-semibold tabular-nums">{row.count}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div className="h-full bg-[#E52323]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-300">
                {(analytics?.by_city || []).map((c) => (
                  <span key={c.city}>
                    {c.city}: <strong className="font-mono">{c.count}</strong>
                  </span>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Fire Station Workload</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                      <th className="py-2">Station</th>
                      <th className="py-2">City</th>
                      <th className="py-2 text-right">Active</th>
                      <th className="py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(analytics?.station_workload || []).map((s) => (
                      <tr key={s.station_id}>
                        <td className="py-2 font-medium text-slate-900 dark:text-white">{s.station_name}</td>
                        <td className="py-2 text-slate-500">{s.city}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{s.active_count}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{s.total_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'stations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-6">
            <form
              onSubmit={handleRegisterStation}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Plus className="w-4 h-4 text-[#E52323]" />
                <h3>Register &amp; Verify Official Fire Station</h3>
              </div>
              <input
                type="text"
                required
                placeholder="Official Station Name"
                value={stName}
                onChange={(e) => setStName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={stProvince}
                  onChange={(e) => setStProvince(e.target.value as ProvinceName)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  {PAKISTAN_PROVINCES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Division"
                  value={stDivision}
                  onChange={(e) => setStDivision(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="text"
                  required
                  placeholder="District"
                  value={stDistrict}
                  onChange={(e) => setStDistrict(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="text"
                  required
                  placeholder="City"
                  value={stCity}
                  onChange={(e) => setStCity(e.target.value)}
                  className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Verified Street Address"
                value={stAddress}
                onChange={(e) => setStAddress(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Official Phone"
                  value={stPhone}
                  onChange={(e) => setStPhone(e.target.value)}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Latitude"
                  value={stLat}
                  onChange={(e) => setStLat(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Longitude"
                  value={stLng}
                  onChange={(e) => setStLng(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-bold rounded-lg bg-[#E52323] text-white hover:bg-red-700"
              >
                Register &amp; Verify Station
              </button>
            </form>

            <form
              onSubmit={handleAddGeo}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Globe2 className="w-4 h-4 text-blue-600" />
                <h3>Extend Pakistan Geo Hierarchy</h3>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={geoProvince}
                  onChange={(e) => setGeoProvince(e.target.value as ProvinceName)}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                >
                  {PAKISTAN_PROVINCES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Division"
                  value={geoDivision}
                  onChange={(e) => setGeoDivision(e.target.value)}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="text"
                  required
                  placeholder="District"
                  value={geoDistrict}
                  onChange={(e) => setGeoDistrict(e.target.value)}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="text"
                  required
                  placeholder="City"
                  value={geoCity}
                  onChange={(e) => setGeoCity(e.target.value)}
                  className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Lat"
                  value={geoLat}
                  onChange={(e) => setGeoLat(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="Lng"
                  value={geoLng}
                  onChange={(e) => setGeoLng(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 text-xs font-semibold rounded-lg bg-[#101B2D] text-white"
              >
                Add District / City Node
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3 overflow-x-auto">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Registered &amp; Sandbox Stations ({stations.length})
            </h3>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                  <th className="py-2">Station</th>
                  <th className="py-2">Location</th>
                  <th className="py-2">Verification</th>
                  <th className="py-2">Operational</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {stations.map((s) => (
                  <tr key={s.station_id}>
                    <td className="py-2.5 pr-2">
                      <div className="font-semibold text-slate-900 dark:text-white">{s.station_name}</div>
                      <div className="text-[11px] text-slate-500">{s.official_phone}</div>
                    </td>
                    <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-300">
                      {s.city}, {s.province}
                    </td>
                    <td className="py-2.5 pr-2">
                      <select
                        value={s.verification_status}
                        onChange={(e) =>
                          handleStationUpdate(s.station_id, {
                            verification_status: e.target.value as FireStation['verification_status'],
                          })
                        }
                        className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      >
                        <option value="VERIFIED">VERIFIED</option>
                        <option value="PENDING_VERIFICATION">PENDING_VERIFICATION</option>
                        <option value="DEMO_SANDBOX">DEMO_SANDBOX</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                      </select>
                    </td>
                    <td className="py-2.5">
                      <select
                        value={s.operational_status}
                        onChange={(e) =>
                          handleStationUpdate(s.station_id, {
                            operational_status: e.target.value as FireStation['operational_status'],
                          })
                        }
                        className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      >
                        <option value="OPERATIONAL">OPERATIONAL</option>
                        <option value="LIMITED">LIMITED</option>
                        <option value="OFFLINE">OFFLINE</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'users' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 overflow-x-auto">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            User &amp; Responder Access Control ({users.length})
          </h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-slate-500">
                <th className="py-2">Name</th>
                <th className="py-2">Email</th>
                <th className="py-2">Role</th>
                <th className="py-2">MFA</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.user_id}>
                  <td className="py-2.5 font-medium text-slate-900 dark:text-white">{u.name}</td>
                  <td className="py-2.5 font-mono text-slate-500">{u.email}</td>
                  <td className="py-2.5">
                    <select
                      value={u.role}
                      onChange={(e) => handleUserUpdate(u.user_id, { role: e.target.value as UserRole })}
                      className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    >
                      <option value="citizen">citizen</option>
                      <option value="firefighter">firefighter</option>
                      <option value="station_dispatcher">station_dispatcher</option>
                      <option value="national_admin">national_admin</option>
                    </select>
                  </td>
                  <td className="py-2.5">{u.mfa_enabled ? 'Enabled' : 'Off'}</td>
                  <td className="py-2.5">
                    <select
                      value={u.account_status}
                      onChange={(e) =>
                        handleUserUpdate(u.user_id, { account_status: e.target.value as 'ACTIVE' | 'SUSPENDED' })
                      }
                      className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'complaints' && (
        <ComplaintResolutionPanel complaints={complaints} onRefreshData={onRefreshData} />
      )}

      {subTab === 'logs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Bell className="w-4 h-4 text-[#E52323]" />
              <h3>Notification Delivery Engine Logs</h3>
            </div>
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {notifications.map((n) => (
                <div
                  key={n.notification_id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {n.incident_id} · {n.channel}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-slate-500">
                        {n.delivery_status} (Attempt {n.attempts})
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRetryNotification(n.notification_id)}
                        className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                        title="Retry delivery"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500">{n.recipient_label}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Security &amp; Dispatch Audit Trail
            </h3>
            <div className="space-y-2 max-h-[420px] overflow-y-auto">
              {auditLogs.map((log) => (
                <div
                  key={log.log_id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{log.action}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Actor: {log.actor_id} ({log.actor_role}) · Record: {log.relevant_record}
                  </div>
                  <div className="text-[11px] text-slate-500">{log.details}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
