import { MessageSquareWarning } from 'lucide-react';
import React, { useState } from 'react';
import { apiFetch } from '../lib/api.ts';
import type { ComplaintRecord, ComplaintStatus } from '../types/pfr.ts';

interface ComplaintResolutionPanelProps {
  complaints: ComplaintRecord[];
  onRefreshData: () => void;
}

export const ComplaintResolutionPanel: React.FC<ComplaintResolutionPanelProps> = ({
  complaints,
  onRefreshData,
}) => {
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [statusById, setStatusById] = useState<Record<string, ComplaintStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (c: ComplaintRecord) => {
    setSavingId(c.complaint_id);
    setFeedback(null);
    setError(null);
    try {
      const nextStatus = statusById[c.complaint_id] || c.status;
      const nextNotes = notesById[c.complaint_id] ?? c.resolution_notes ?? '';
      await apiFetch(`/api/complaints/${c.complaint_id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          resolution_notes: nextNotes,
        }),
      });
      setFeedback(`Complaint ${c.complaint_id} updated to ${nextStatus}.`);
      onRefreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update complaint.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquareWarning className="w-4 h-4 text-[#E52323]" />
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            Citizen Complaints &amp; AI Triage Queue ({complaints.length})
          </h3>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">
          Open / Escalated: {complaints.filter((c) => c.status !== 'RESOLVED' && c.status !== 'DISMISSED').length}
        </span>
      </div>

      {feedback && (
        <div className="p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-2.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {complaints.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">No citizen complaints recorded.</p>
        ) : (
          complaints.map((c) => (
            <div
              key={c.complaint_id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{c.complaint_id}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#E52323]">{c.priority}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-600 dark:text-slate-300">{c.category.replaceAll('_', ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">{c.city}, {c.province}</span>
                  {c.incident_id && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-blue-600 dark:text-blue-400">Incident: {c.incident_id}</span>
                    </>
                  )}
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {new Date(c.created_at).toLocaleString()}
                </span>
              </div>

              <div className="text-sm font-semibold text-slate-900 dark:text-white">{c.subject}</div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">{c.description}</p>

              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Complainant:{' '}
                <strong>
                  {c.is_anonymous ? 'Anonymous' : `${c.complainant_name || 'Citizen'} (${c.complainant_phone || 'No phone'})`}
                </strong>
                {c.assigned_station_name ? ` · Assigned Station: ${c.assigned_station_name}` : ''}
              </div>

              {c.ai_triage_summary && (
                <div className="p-2.5 rounded-lg border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/30 text-[11px] text-indigo-900 dark:text-indigo-200">
                  <strong>AI Triage Summary:</strong> {c.ai_triage_summary}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <select
                  value={statusById[c.complaint_id] || c.status}
                  onChange={(e) =>
                    setStatusById((prev) => ({ ...prev, [c.complaint_id]: e.target.value as ComplaintStatus }))
                  }
                  aria-label={`Status for ${c.complaint_id}`}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="OPEN">OPEN</option>
                  <option value="UNDER_REVIEW">UNDER REVIEW</option>
                  <option value="ESCALATED">ESCALATED</option>
                  <option value="RESOLVED">RESOLVED</option>
                  <option value="DISMISSED">DISMISSED</option>
                </select>
                <input
                  type="text"
                  value={notesById[c.complaint_id] ?? c.resolution_notes ?? ''}
                  onChange={(e) =>
                    setNotesById((prev) => ({ ...prev, [c.complaint_id]: e.target.value }))
                  }
                  placeholder="Enter dispatcher resolution or follow-up action..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={savingId === c.complaint_id}
                  onClick={() => handleSave(c)}
                  className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-[#101B2D] text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {savingId === c.complaint_id ? 'Saving...' : 'Update Complaint'}
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
