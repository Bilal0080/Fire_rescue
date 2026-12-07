import {
  AlertOctagon,
  Building2,
  CheckCircle2,
  Clock,
  Sparkles,
  Truck,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { AuthUser, ComplaintRecord, FireEngine, FireStation, Incident, RescueDrone } from '../types/pfr.ts';
import { ComplaintResolutionPanel } from './ComplaintResolutionPanel.tsx';
import { DroneCommandPanel } from './DroneCommandPanel.tsx';
import { LiveGISMap } from './LiveGISMap.tsx';

interface StationDashboardProps {
  currentUser: AuthUser | null;
  incidents: Incident[];
  stations: FireStation[];
  engines: FireEngine[];
  drones: RescueDrone[];
  complaints: ComplaintRecord[];
  onRequestAuth: () => void;
  onRefreshData: () => void;
}

export const StationDashboard: React.FC<StationDashboardProps> = ({
  currentUser,
  incidents,
  stations,
  engines,
  drones,
  complaints,
  onRequestAuth,
  onRefreshData,
}) => {
  const [selectedStationId, setSelectedStationId] = useState<string>(
    currentUser?.station_id || stations[0]?.station_id || ''
  );
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [assignVehicleId, setAssignVehicleId] = useState<string>('');
  const [assignFirefighterId, setAssignFirefighterId] = useState<string>('');
  const [responders, setResponders] = useState<AuthUser[]>([]);
  const [aiTriageResult, setAiTriageResult] = useState<{
    summary_en: string;
    missing_details: string[];
    possible_duplicate_incident_id: string | null;
    priority_rationale: string;
    advisory_disclaimer: string;
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'active' | 'history' | 'complaints'>('active');

  const isAuthorized =
    currentUser &&
    (currentUser.role === 'station_dispatcher' || currentUser.role === 'national_admin');

  useEffect(() => {
    if (!selectedStationId && stations.length > 0) {
      setSelectedStationId(currentUser?.station_id || stations[0].station_id);
    }
  }, [stations, currentUser, selectedStationId]);

  useEffect(() => {
    if (!isAuthorized) return;
    apiFetch<{ users: AuthUser[] }>('/api/users')
      .then((res) => setResponders(res.users.filter((u) => u.role === 'firefighter')))
      .catch(() => {});
  }, [isAuthorized]);

  const stationEngines = useMemo(
    () => engines.filter((e) => !selectedStationId || e.station_id === selectedStationId),
    [engines, selectedStationId]
  );

  const availableEngines = useMemo(
    () => stationEngines.filter((e) => e.availability === 'AVAILABLE'),
    [stationEngines]
  );

  const visibleIncidents = useMemo(() => {
    return incidents.filter((inc) => {
      const closed = inc.incident_status === 'INCIDENT RESOLVED' || inc.incident_status === 'CANCELLED';
      return viewMode === 'active' ? !closed : closed;
    });
  }, [incidents, viewMode]);

  const selectedIncident = useMemo(
    () =>
      incidents.find((i) => i.incident_id === selectedIncidentId) ||
      visibleIncidents[0] ||
      null,
    [incidents, selectedIncidentId, visibleIncidents]
  );

  if (!isAuthorized) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-8 text-center space-y-4">
        <Building2 className="w-10 h-10 text-[#E52323] mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Fire Station Dispatch Console
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto">
          Sign in with an authorized Station Dispatcher or National Admin account to acknowledge alerts, assign fire engines, manage station fleets, and escalate emergencies.
        </p>
        <button
          type="button"
          onClick={onRequestAuth}
          className="px-5 py-2.5 rounded-xl bg-[#E52323] text-white text-sm font-semibold hover:bg-red-700"
        >
          Sign In / Switch Demo Dispatcher
        </button>
      </div>
    );
  }

  const handleAcknowledge = async (incidentId: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/incidents/${incidentId}/acknowledge`, { method: 'POST' });
      onRefreshData();
      setFeedback(`Incident ${incidentId} acknowledged by station dispatcher.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Failed to acknowledge.');
    }
  };

  const handleAssign = async (incidentId: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/incidents/${incidentId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          station_id: selectedStationId,
          vehicle_id: assignVehicleId || undefined,
          firefighter_id: assignFirefighterId || undefined,
        }),
      });
      onRefreshData();
      setFeedback(`Assigned station ${selectedStationId} to ${incidentId}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Assignment failed.');
    }
  };

  const handleEscalate = async (incidentId: string) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/incidents/${incidentId}/escalate`, { method: 'POST' });
      onRefreshData();
      setFeedback(`Incident ${incidentId} escalated to Central Dispatch and neighboring stations.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Escalation failed.');
    }
  };

  const handleEngineAvailability = async (vehicleId: string, availability: FireEngine['availability']) => {
    try {
      await apiFetch(`/api/engines/${vehicleId}`, {
        method: 'PATCH',
        body: JSON.stringify({ availability }),
      });
      onRefreshData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Unable to update engine.');
    }
  };

  const runAiTriage = async (incidentId: string) => {
    setAiLoading(true);
    setAiTriageResult(null);
    try {
      const res = await apiFetch<{ analysis: typeof aiTriageResult }>(`/api/ai/triage/${incidentId}`, {
        method: 'POST',
      });
      setAiTriageResult(res.analysis);
      onRefreshData();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'AI triage unavailable.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Station Toolbar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Station Operations Desk
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Dispatcher: {currentUser.name}
            </p>
          </div>
          <select
            value={selectedStationId}
            onChange={(e) => setSelectedStationId(e.target.value)}
            aria-label="Active fire station"
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
          >
            {stations.map((s) => (
              <option key={s.station_id} value={s.station_id}>
                {s.station_name} ({s.city})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setViewMode('active')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              viewMode === 'active'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Active Calls ({incidents.filter((i) => i.incident_status !== 'INCIDENT RESOLVED' && i.incident_status !== 'CANCELLED').length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('history')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              viewMode === 'history'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Historical Records
          </button>
          <button
            type="button"
            onClick={() => setViewMode('complaints')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md ${
              viewMode === 'complaints'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Complaints ({complaints.filter((c) => c.status !== 'RESOLVED' && c.status !== 'DISMISSED').length})
          </button>
        </div>
      </div>

      {feedback && (
        <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {viewMode === 'complaints' ? (
        <ComplaintResolutionPanel complaints={complaints} onRefreshData={onRefreshData} />
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Incoming Queue & Dispatch Controls */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {viewMode === 'active' ? 'Incoming & Active Incidents' : 'Closed / Historical Incidents'}
            </h3>
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {visibleIncidents.map((inc) => (
                <button
                  key={inc.incident_id}
                  type="button"
                  onClick={() => {
                    setSelectedIncidentId(inc.incident_id);
                    setAiTriageResult(null);
                  }}
                  className={`w-full text-left p-3 rounded-xl border transition-colors ${
                    selectedIncident?.incident_id === inc.incident_id
                      ? 'border-[#E52323] bg-red-50/40 dark:bg-red-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {inc.incident_id}
                    </span>
                    <span className="font-semibold text-[#E52323]">{inc.severity}</span>
                  </div>
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200 mt-1">
                    {inc.incident_type} — {inc.city}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 mt-1">
                    <span>{inc.incident_status}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(inc.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                </button>
              ))}
              {visibleIncidents.length === 0 && (
                <p className="text-xs text-slate-500 py-4 text-center">No incidents in this view.</p>
              )}
            </div>
          </div>

          {selectedIncident && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-xs font-mono font-bold text-[#E52323]">
                    {selectedIncident.incident_id}
                  </div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                    {selectedIncident.incident_type}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {selectedIncident.address} ({selectedIncident.city}, {selectedIncident.province})
                  </p>
                </div>
                <div className="text-right text-[11px] text-slate-500 font-mono tabular-nums">
                  <div className="flex items-center gap-1 justify-end">
                    <Clock className="w-3 h-3" />
                    {Math.max(1, Math.round((Date.now() - new Date(selectedIncident.created_at).getTime()) / 60000))}m ago
                  </div>
                  {selectedIncident.escalated && (
                    <div className="text-[#E52323] font-semibold mt-0.5">ESCALATED</div>
                  )}
                </div>
              </div>

              {selectedIncident.description && (
                <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 p-2.5 rounded-lg">
                  {selectedIncident.description}
                </p>
              )}

              {selectedIncident.reporter_name && (
                <div className="text-xs text-slate-500">
                  Reporter: <strong>{selectedIncident.reporter_name}</strong> ({selectedIncident.reporter_phone})
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleAcknowledge(selectedIncident.incident_id)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#101B2D] text-white flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Acknowledge
                </button>
                <button
                  type="button"
                  onClick={() => handleEscalate(selectedIncident.incident_id)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 flex items-center gap-1.5"
                >
                  <AlertOctagon className="w-3.5 h-3.5" /> Escalate
                </button>
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => runAiTriage(selectedIncident.incident_id)}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#E52323]" />
                  {aiLoading ? 'Triaging...' : 'AI Triage Summary'}
                </button>
              </div>

              {aiTriageResult && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs space-y-1.5">
                  <div>
                    <strong>Summary:</strong> {aiTriageResult.summary_en}
                  </div>
                  <div>
                    <strong>Priority Rationale:</strong> {aiTriageResult.priority_rationale}
                  </div>
                  {aiTriageResult.possible_duplicate_incident_id && (
                    <div className="text-amber-700 dark:text-amber-300 font-semibold">
                      Possible Duplicate of {aiTriageResult.possible_duplicate_incident_id}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">{aiTriageResult.advisory_disclaimer}</div>
                </div>
              )}

              {/* Assign Engine & Responder */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Assign Fire Engine &amp; Team
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={assignVehicleId}
                    onChange={(e) => setAssignVehicleId(e.target.value)}
                    className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="">Select Available Engine ({availableEngines.length})</option>
                    {availableEngines.map((eng) => (
                      <option key={eng.vehicle_id} value={eng.vehicle_id}>
                        {eng.vehicle_number} — {eng.engine_type}
                      </option>
                    ))}
                  </select>

                  <select
                    value={assignFirefighterId}
                    onChange={(e) => setAssignFirefighterId(e.target.value)}
                    className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="">Select Responder Team</option>
                    {responders.map((r) => (
                      <option key={r.user_id} value={r.user_id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => handleAssign(selectedIncident.incident_id)}
                  className="w-full py-2 text-xs font-bold rounded-lg bg-[#E52323] text-white hover:bg-red-700"
                >
                  Dispatch Station &amp; Selected Unit
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Map + Drone Command + Fleet & Personnel Management */}
        <div className="lg:col-span-7 space-y-5">
          <LiveGISMap
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            selectedIncidentId={selectedIncident?.incident_id}
            onSelectIncident={(inc) => setSelectedIncidentId(inc.incident_id)}
            heightClass="h-[380px]"
          />

          <DroneCommandPanel
            selectedIncident={selectedIncident}
            drones={drones}
            onRefreshData={onRefreshData}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Truck className="w-4 h-4 text-[#E52323]" />
                <h3>Station Fire Engines ({stationEngines.length})</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {stationEngines.map((eng) => (
                  <div key={eng.vehicle_id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{eng.vehicle_number}</div>
                      <div className="text-[11px] text-slate-500">{eng.engine_type}</div>
                    </div>
                    <select
                      value={eng.availability}
                      onChange={(e) =>
                        handleEngineAvailability(eng.vehicle_id, e.target.value as FireEngine['availability'])
                      }
                      aria-label={`Availability for ${eng.vehicle_number}`}
                      className="px-2 py-1 text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    >
                      <option value="AVAILABLE">AVAILABLE</option>
                      <option value="DISPATCHED">DISPATCHED</option>
                      <option value="MAINTENANCE">MAINTENANCE</option>
                      <option value="OFF_DUTY">OFF_DUTY</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                <Users className="w-4 h-4 text-blue-600" />
                <h3>Verified Responders ({responders.length})</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {responders.map((r) => (
                  <div key={r.user_id} className="py-2 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{r.name}</div>
                      <div className="text-[11px] text-slate-500">
                        Station: {r.station_id || 'Unassigned'} · {r.account_status}
                      </div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-500">{r.preferred_language.toUpperCase()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
