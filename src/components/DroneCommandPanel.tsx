import { Flame, HeartHandshake, Navigation, RotateCcw, ShieldCheck, UserCheck } from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { DroneInstruction, Incident, RescueDrone } from '../types/pfr.ts';

interface DroneCommandPanelProps {
  selectedIncident: Incident | null;
  drones: RescueDrone[];
  onRefreshData: () => void;
}

export const DroneCommandPanel: React.FC<DroneCommandPanelProps> = ({
  selectedIncident,
  drones,
  onRefreshData,
}) => {
  const [selectedDroneId, setSelectedDroneId] = useState<string>(drones[0]?.drone_id || '');
  const [customNote, setCustomNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const incidentDrones = useMemo(
    () =>
      selectedIncident
        ? drones.filter((d) => d.assigned_incident_id === selectedIncident.incident_id)
        : [],
    [drones, selectedIncident]
  );

  const targetDroneId = selectedDroneId || drones[0]?.drone_id || '';

  const instructDrone = async (instruction: DroneInstruction) => {
    if (!targetDroneId || !selectedIncident) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ drone: RescueDrone }>(`/api/drones/${targetDroneId}/instruct`, {
        method: 'POST',
        body: JSON.stringify({
          incident_id: selectedIncident.incident_id,
          instruction,
          instruction_note: customNote || undefined,
        }),
      });
      setMessage(
        `${res.drone.callsign} launched: ${instruction.replaceAll('_', ' ')} (${res.drone.detected_humans.length} human thermal signatures scanned).`
      );
      setCustomNote('');
      onRefreshData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Unable to send drone command.');
    } finally {
      setBusy(false);
    }
  };

  const progressMission = async (
    droneId: string,
    action: 'ENGAGE_FIRE_SUPPRESSION' | 'SAVE_HUMAN_LIFE' | 'RECALL_BASE',
    humanId?: string
  ) => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ drone: RescueDrone }>(`/api/drones/${droneId}/progress`, {
        method: 'POST',
        body: JSON.stringify({ action, human_id: humanId }),
      });
      if (action === 'ENGAGE_FIRE_SUPPRESSION') {
        setMessage(
          res.drone.fire_intensity_pct === 0
            ? `${res.drone.callsign}: Fire suppressed to 0%. Incident marked FIRE UNDER CONTROL.`
            : `${res.drone.callsign}: Fire intensity reduced to ${res.drone.fire_intensity_pct}%.`
        );
      } else if (action === 'SAVE_HUMAN_LIFE') {
        setMessage(`${res.drone.callsign}: Human life confirmed saved (Total saved: ${res.drone.lives_saved_count}).`);
      } else {
        setMessage(`${res.drone.callsign}: Returned to station standby.`);
      }
      onRefreshData();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Drone action failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Navigation className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h3>Aerial Fire-Suppression &amp; Life-Rescue Drones</h3>
        </div>
        <span className="text-[11px] font-mono text-slate-500">
          {drones.filter((d) => d.status !== 'STANDBY').length} Active · {drones.reduce((sum, d) => sum + d.lives_saved_count, 0)} Lives Saved
        </span>
      </div>

      {message && (
        <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 text-xs text-indigo-900 dark:text-indigo-200">
          {message}
        </div>
      )}

      {selectedIncident ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select
              value={targetDroneId}
              onChange={(e) => setSelectedDroneId(e.target.value)}
              aria-label="Select rescue drone"
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            >
              {drones.map((d) => (
                <option key={d.drone_id} value={d.drone_id}>
                  {d.callsign} ({d.status} · Bat {d.battery_pct}%)
                </option>
              ))}
            </select>

            <input
              type="text"
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="Flight instruction (e.g. Clear roof fire & guide stairwell)"
              className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              disabled={busy || !targetDroneId}
              onClick={() => instructDrone('SUPPRESS_FIRE')}
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-[#E52323] text-white hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <Flame className="w-3.5 h-3.5" />
              Remove Fire Now
            </button>
            <button
              type="button"
              disabled={busy || !targetDroneId}
              onClick={() => instructDrone('THERMAL_RESCUE_SCAN')}
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <HeartHandshake className="w-3.5 h-3.5" />
              Locate Human Lives
            </button>
            <button
              type="button"
              disabled={busy || !targetDroneId}
              onClick={() => instructDrone('DROP_SUPPRESSANT_AND_RESCUE')}
              className="px-3 py-2 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Suppress + Save Lives
            </button>
          </div>

          {/* Active Drone Operations for Selected Incident */}
          {incidentDrones.map((drone) => (
            <div
              key={drone.drone_id}
              className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/60 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white">{drone.callsign}</span>
                  <span className="text-slate-500 ml-2">
                    Alt {drone.altitude_m}m · Bat {drone.battery_pct}% · Suppressant {drone.suppressant_load_pct}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || drone.fire_intensity_pct === 0}
                    onClick={() => progressMission(drone.drone_id, 'ENGAGE_FIRE_SUPPRESSION')}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded bg-[#E52323] text-white disabled:opacity-50"
                  >
                    Drop Suppressant (-40% Fire)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => progressMission(drone.drone_id, 'RECALL_BASE')}
                    className="px-2.5 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Recall
                  </button>
                </div>
              </div>

              {/* Fire Intensity Progress */}
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-600 dark:text-slate-300">Active Fire Intensity</span>
                  <span className="font-mono font-bold tabular-nums text-[#E52323]">
                    {drone.fire_intensity_pct}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#E52323] transition-all"
                    style={{ width: `${drone.fire_intensity_pct}%` }}
                  />
                </div>
              </div>

              {/* Detected Human Lives & Save Confirmation */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Detected Human Lives ({drone.detected_humans.length}) · Saved: {drone.lives_saved_count}
                </div>
                {drone.detected_humans.map((h) => {
                  const isSaved = h.status === 'SAVED_BY_RESCUE';
                  return (
                    <div
                      key={h.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 text-xs"
                    >
                      <div>
                        <div className="font-medium text-slate-900 dark:text-white">{h.label}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {h.confidence} · {h.lat.toFixed(5)}, {h.lng.toFixed(5)}
                        </div>
                      </div>
                      {isSaved ? (
                        <span className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
                          <UserCheck className="w-3.5 h-3.5" /> LIFE SAVED
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => progressMission(drone.drone_id, 'SAVE_HUMAN_LIFE', h.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold rounded bg-emerald-600 text-white hover:bg-emerald-700"
                        >
                          Save &amp; Mark Extracted
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">Select an incident to instruct aerial fire-suppression and human-rescue drones.</p>
      )}
    </div>
  );
};
