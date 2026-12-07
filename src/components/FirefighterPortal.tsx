import { Check, MapPin, Navigation, Radio, ShieldCheck, Truck, XCircle } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type {
  AuthUser,
  DispatchRecord,
  FireEngine,
  FireStation,
  Incident,
  IncidentStatus,
  RescueDrone,
} from '../types/pfr.ts';
import { DroneCommandPanel } from './DroneCommandPanel.tsx';
import { LiveGISMap } from './LiveGISMap.tsx';

interface FirefighterPortalProps {
  currentUser: AuthUser | null;
  incidents: Incident[];
  stations: FireStation[];
  engines: FireEngine[];
  drones: RescueDrone[];
  onRequestAuth: () => void;
  onRefreshData: () => void;
}

export const FirefighterPortal: React.FC<FirefighterPortalProps> = ({
  currentUser,
  incidents,
  stations,
  engines,
  drones,
  onRequestAuth,
  onRefreshData,
}) => {
  const [dispatches, setDispatches] = useState<DispatchRecord[]>([]);
  const [selectedIncidentId, setSelectedIncidentId] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [completionNotes, setCompletionNotes] = useState('');
  const [rescuedCount, setRescuedCount] = useState('0');
  const [gpsSharing, setGpsSharing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const isResponderAuthorized =
    currentUser &&
    (currentUser.role === 'firefighter' ||
      currentUser.role === 'station_dispatcher' ||
      currentUser.role === 'national_admin');

  const loadDispatches = async () => {
    if (!isResponderAuthorized) return;
    try {
      const res = await apiFetch<{ dispatches: DispatchRecord[] }>('/api/dispatches');
      setDispatches(res.dispatches);
    } catch {
      // Handled by UI state
    }
  };

  useEffect(() => {
    loadDispatches();
  }, [currentUser, incidents]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const activeDispatches = useMemo(
    () => dispatches.filter((d) => d.dispatch_status !== 'RESOLVED' && d.dispatch_status !== 'REJECTED'),
    [dispatches]
  );

  const myStationEngines = useMemo(
    () =>
      currentUser?.station_id
        ? engines.filter((e) => e.station_id === currentUser.station_id)
        : engines,
    [engines, currentUser]
  );

  const selectedIncident = useMemo(
    () =>
      incidents.find((i) => i.incident_id === selectedIncidentId) ||
      incidents.find((i) => i.incident_id === activeDispatches[0]?.incident_id) ||
      null,
    [incidents, selectedIncidentId, activeDispatches]
  );

  const activeEngineForIncident = useMemo(
    () =>
      engines.find((e) => e.assigned_incident_id === selectedIncident?.incident_id) ||
      myStationEngines[0] ||
      null,
    [engines, myStationEngines, selectedIncident]
  );

  if (!isResponderAuthorized) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-8 text-center space-y-4">
        <Truck className="w-10 h-10 text-[#E52323] mx-auto" />
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Firefighter Responder Application
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-lg mx-auto">
          Sign in with an authorized Firefighter, Station Dispatcher, or National Admin account to receive assignments, share live vehicle GPS, and submit containment reports.
        </p>
        <button
          type="button"
          onClick={onRequestAuth}
          className="px-5 py-2.5 rounded-xl bg-[#E52323] text-white text-sm font-semibold hover:bg-red-700"
        >
          Sign In / Switch Demo Responder
        </button>
      </div>
    );
  }

  const handleDispatchResponse = async (dispatchId: string, action: 'ACCEPT' | 'REJECT') => {
    setStatusMessage(null);
    try {
      await apiFetch(`/api/dispatches/${dispatchId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ action, rejection_reason: action === 'REJECT' ? rejectReason : undefined }),
      });
      setRejectId(null);
      setRejectReason('');
      await loadDispatches();
      onRefreshData();
      setStatusMessage(action === 'ACCEPT' ? 'Assignment accepted.' : 'Assignment rejected and escalated for reassignment.');
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Unable to update assignment.');
    }
  };

  const handleStatusUpdate = async (incidentId: string, status: IncidentStatus) => {
    setStatusMessage(null);
    try {
      await apiFetch(`/api/incidents/${incidentId}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status,
          completion_notes: status === 'INCIDENT RESOLVED' ? completionNotes : undefined,
          rescued_count: status === 'INCIDENT RESOLVED' ? Number(rescuedCount || 0) : undefined,
        }),
      });
      await loadDispatches();
      onRefreshData();
      setStatusMessage(`Incident ${incidentId} updated to ${status}.`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Failed to update status.');
    }
  };

  const toggleVehicleGps = async () => {
    if (!activeEngineForIncident) return;
    if (gpsSharing) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      await apiFetch(`/api/engines/${activeEngineForIncident.vehicle_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ gps_authorized: false }),
      });
      setGpsSharing(false);
      onRefreshData();
      return;
    }

    if (!navigator.geolocation) {
      setStatusMessage('Device GPS is not available in this browser.');
      return;
    }

    setGpsSharing(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        await apiFetch(`/api/engines/${activeEngineForIncident.vehicle_id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            gps_authorized: true,
            current_lat: Math.round(pos.coords.latitude * 100000) / 100000,
            current_lng: Math.round(pos.coords.longitude * 100000) / 100000,
          }),
        });
        onRefreshData();
      },
      () => {
        setStatusMessage('Location permission denied. Live vehicle GPS remains disabled.');
        setGpsSharing(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">
            Responder Unit Console — {currentUser.name}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Station: {currentUser.station_id || 'All Regions'} · Assigned Engine:{' '}
            {activeEngineForIncident?.vehicle_number || 'None'}
          </p>
        </div>

        <button
          type="button"
          onClick={toggleVehicleGps}
          disabled={!activeEngineForIncident}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 ${
            gpsSharing
              ? 'bg-emerald-600 text-white'
              : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Radio className="w-4 h-4" />
          {gpsSharing ? 'Authorized Live GPS Sharing: ON' : 'Share Authorized Vehicle GPS'}
        </button>
      </div>

      {statusMessage && (
        <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Assignment Queue */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Assigned Emergency Alerts ({activeDispatches.length})
            </h3>
            {activeDispatches.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No active dispatch assignments right now.</p>
            ) : (
              <div className="space-y-3">
                {activeDispatches.map((d) => {
                  const inc = incidents.find((i) => i.incident_id === d.incident_id);
                  return (
                    <div
                      key={d.dispatch_id}
                      onClick={() => setSelectedIncidentId(d.incident_id)}
                      className={`p-3.5 rounded-xl border cursor-pointer transition-colors space-y-2.5 ${
                        selectedIncident?.incident_id === d.incident_id
                          ? 'border-[#E52323] bg-red-50/40 dark:bg-red-950/20'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {d.incident_id}
                        </span>
                        <span className="font-semibold text-[#E52323]">{d.dispatch_status}</span>
                      </div>
                      {inc && (
                        <div className="text-xs text-slate-600 dark:text-slate-300">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {inc.incident_type} · {inc.severity}
                          </div>
                          <div>{inc.address} ({inc.city})</div>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2 pt-1">
                        {d.dispatch_status === 'ASSIGNED' || d.dispatch_status === 'DISPATCHED' ? (
                          <>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDispatchResponse(d.dispatch_id, 'ACCEPT');
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" /> Accept
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRejectId(d.dispatch_id);
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-red-300 text-red-700 dark:text-red-300 flex items-center gap-1"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        ) : null}
                      </div>

                      {rejectId === d.dispatch_id && (
                        <div className="pt-2 space-y-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="text"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Mandatory rejection reason (e.g. mechanical fault, engaged elsewhere)"
                            className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => handleDispatchResponse(d.dispatch_id, 'REJECT')}
                            className="px-3 py-1 text-xs font-semibold rounded bg-[#E52323] text-white"
                          >
                            Confirm Rejection
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Responder Status Progression & Completion Report */}
          {selectedIncident && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Response Controls — {selectedIncident.incident_id}
                </h3>
                <a
                  href={`https://www.openstreetmap.org/directions?to=${selectedIncident.latitude},${selectedIncident.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 flex items-center gap-1 hover:underline"
                >
                  <Navigation className="w-3.5 h-3.5" /> Open Directions
                </a>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    'TEAM ON THE WAY',
                    'ARRIVED AT LOCATION',
                    'FIRE UNDER CONTROL',
                  ] as IncidentStatus[]
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleStatusUpdate(selectedIncident.incident_id, st)}
                    className={`px-3 py-2 text-xs font-semibold rounded-lg border text-left transition-colors ${
                      selectedIncident.incident_status === st
                        ? 'border-[#E52323] bg-red-50 dark:bg-red-950/30 text-[#E52323]'
                        : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>Incident Completion Report</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-500 mb-1">People Rescued</label>
                    <input
                      type="number"
                      min={0}
                      value={rescuedCount}
                      onChange={(e) => setRescuedCount(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => handleStatusUpdate(selectedIncident.incident_id, 'INCIDENT RESOLVED')}
                      className="w-full py-1.5 px-3 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      Mark Incident Resolved
                    </button>
                  </div>
                </div>
                <textarea
                  rows={2}
                  value={completionNotes}
                  onChange={(e) => setCompletionNotes(e.target.value)}
                  placeholder="Containment summary, cause notes, equipment used, handover details..."
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
            </div>
          )}
        </div>

        {/* Live Navigation Map */}
        <div className="lg:col-span-7 space-y-3">
          {selectedIncident && (
            <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#E52323]" />
                <span>
                  Target: <strong>{selectedIncident.address}</strong> ({selectedIncident.latitude.toFixed(5)},{' '}
                  {selectedIncident.longitude.toFixed(5)})
                </span>
              </div>
              <span className="font-mono text-slate-500">
                Status: {selectedIncident.incident_status}
              </span>
            </div>
          )}

          <LiveGISMap
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            selectedIncidentId={selectedIncident?.incident_id}
            onSelectIncident={(inc) => setSelectedIncidentId(inc.incident_id)}
            heightClass="h-[460px]"
            centerOverride={
              selectedIncident ? [selectedIncident.latitude, selectedIncident.longitude] : null
            }
            zoomOverride={selectedIncident ? 13 : 5}
          />

          <DroneCommandPanel
            selectedIncident={selectedIncident}
            drones={drones}
            onRefreshData={onRefreshData}
          />
        </div>
      </div>
    </div>
  );
};
