import {
  AlertTriangle,
  Building2,
  Camera,
  CheckCircle2,
  Hospital,
  LocateFixed,
  Mic,
  PhoneCall,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  loadOfflineDrafts,
  removeOfflineDraft,
  saveOfflineDraft,
  useOnlineStatus,
} from '../hooks/useOnlineStatus.ts';
import { SEVERITY_LABELS_UR, TRANSLATIONS, TYPE_LABELS_UR, tStatus } from '../i18n/translations.ts';
import { apiFetch } from '../lib/api.ts';
import {
  INCIDENT_STATUS_ORDER,
  INCIDENT_TYPES,
  PAKISTAN_PROVINCES,
  type AuthUser,
  type ComplaintRecord,
  type FireEngine,
  type FireStation,
  type GeoRegion,
  type HospitalRecord,
  type Incident,
  type IncidentMediaItem,
  type IncidentType,
  type Language,
  type OfflineDraft,
  type RescueDrone,
  type Severity,
} from '../types/pfr.ts';
import { ComplaintAgentPanel } from './ComplaintAgentPanel.tsx';
import { LiveGISMap } from './LiveGISMap.tsx';

interface CitizenPortalProps {
  lang: Language;
  currentUser: AuthUser | null;
  incidents: Incident[];
  stations: FireStation[];
  drones: RescueDrone[];
  complaints: ComplaintRecord[];
  hospitals: HospitalRecord[];
  regions: GeoRegion[];
  onIncidentCreated: (incident: Incident) => void;
  onRefreshData: () => void;
}

interface AiAnalysisResult {
  detected_language: 'en' | 'ur' | 'mixed';
  suggested_incident_type: string;
  suggested_severity: Severity;
  extracted_location: string;
  extracted_city: string;
  summary_en: string;
  summary_ur: string;
  missing_details: string[];
  possible_duplicate_incident_id: string | null;
  duplicate_reason: string | null;
  priority_rationale: string;
  advisory_disclaimer: string;
}

export const CitizenPortal: React.FC<CitizenPortalProps> = ({
  lang,
  currentUser,
  incidents,
  stations,
  drones,
  complaints,
  hospitals,
  regions,
  onIncidentCreated,
  onRefreshData,
}) => {
  const t = TRANSLATIONS[lang];
  const isOnline = useOnlineStatus();

  const [sosOpen, setSosOpen] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'detecting' | 'captured' | 'unavailable'>('idle');
  const [coords, setCoords] = useState<{ lat: number; lng: number }>({ lat: 33.6844, lng: 73.0479 });
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('Islamabad');
  const [district, setDistrict] = useState('Islamabad');
  const [province, setProvince] = useState('Islamabad Capital Territory');
  const [incidentType, setIncidentType] = useState<IncidentType>('Residential building fire');
  const [severity, setSeverity] = useState<Severity>('HIGH');
  const [affectedPeople, setAffectedPeople] = useState<string>('');
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [reporterName, setReporterName] = useState(currentUser?.name || '');
  const [reporterPhone, setReporterPhone] = useState(currentUser?.phone || '');
  const [mediaItems, setMediaItems] = useState<IncidentMediaItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submissionNotice, setSubmissionNotice] = useState<{
    incidentId: string;
    message: string;
    duplicateOf: string | null;
  } | null>(null);

  // Optional AI assistant state
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiAnalysisResult | null>(null);
  const [listening, setListening] = useState(false);

  // Offline drafts
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineDraft[]>(() => loadOfflineDrafts());

  // Live incident tracking
  const [trackedId, setTrackedId] = useState<string>(() => incidents[0]?.incident_id || '');
  const [trackedEngines, setTrackedEngines] = useState<FireEngine[]>([]);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelForm, setShowCancelForm] = useState(false);

  // Nearby stations & hospitals sorted by current coords
  const [nearbyStations, setNearbyStations] = useState<FireStation[]>(stations);
  const [nearbyHospitals, setNearbyHospitals] = useState<HospitalRecord[]>(hospitals);

  useEffect(() => {
    if (currentUser) {
      setReporterName(currentUser.name);
      setReporterPhone(currentUser.phone);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!trackedId && incidents.length > 0) {
      setTrackedId(incidents[0].incident_id);
    }
  }, [incidents, trackedId]);

  const trackedIncident = useMemo(
    () => incidents.find((i) => i.incident_id.toUpperCase() === trackedId.trim().toUpperCase()) || null,
    [incidents, trackedId]
  );

  useEffect(() => {
    if (!trackedIncident) {
      setTrackedEngines([]);
      return;
    }
    apiFetch<{ engines: FireEngine[] }>(`/api/engines?incident_id=${encodeURIComponent(trackedIncident.incident_id)}`)
      .then((res) => setTrackedEngines(res.engines))
      .catch(() => {});
  }, [trackedIncident]);

  useEffect(() => {
    apiFetch<{ stations: FireStation[] }>(`/api/stations?lat=${coords.lat}&lng=${coords.lng}`)
      .then((res) => setNearbyStations(res.stations))
      .catch(() => setNearbyStations(stations));
    apiFetch<{ hospitals: HospitalRecord[] }>(`/api/hospitals?lat=${coords.lat}&lng=${coords.lng}`)
      .then((res) => setNearbyHospitals(res.hospitals))
      .catch(() => setNearbyHospitals(hospitals));
  }, [coords.lat, coords.lng, stations, hospitals]);

  const detectGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('unavailable');
      return;
    }
    setGpsStatus('detecting');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Math.round(pos.coords.latitude * 100000) / 100000;
        const lng = Math.round(pos.coords.longitude * 100000) / 100000;
        setCoords({ lat, lng });
        setGpsStatus('captured');
        if (!address) {
          setAddress(`GPS Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
        }
      },
      () => {
        setGpsStatus('unavailable');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const openSosFlow = () => {
    setSubmitError(null);
    setSosOpen(true);
    detectGps();
  };

  const handleCitySelect = (selectedCity: string) => {
    setCity(selectedCity);
    const match = regions.find((r) => r.city === selectedCity);
    if (match) {
      setProvince(match.province);
      setDistrict(match.district);
      setCoords({ lat: match.latitude, lng: match.longitude });
      setAddress(`${match.city}, ${match.district}, ${match.province}`);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []).slice(0, 3 - mediaItems.length);
    for (const file of files) {
      if (file.size > 1_800_000) {
        setSubmitError('Each photo or short video clip must be under 1.8 MB.');
        continue;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setMediaItems((prev) => [
            ...prev.slice(0, 2),
            {
              id: `${Date.now()}-${file.name}`,
              name: file.name,
              mimeType: file.type,
              dataUrl: reader.result as string,
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setAiError('Voice recognition is not supported in this browser. Type Urdu or English text instead.');
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = lang === 'ur' ? 'ur-PK' : 'en-PK';
    rec.interimResults = false;
    setListening(true);
    setAiError(null);
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      setAiInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleAiAnalyze = async () => {
    if (!aiInput.trim()) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiFetch<{ analysis: AiAnalysisResult }>('/api/ai/analyze-report', {
        method: 'POST',
        body: JSON.stringify({ text: aiInput }),
      });
      setAiResult(res.analysis);
      if (INCIDENT_TYPES.includes(res.analysis.suggested_incident_type as IncidentType)) {
        setIncidentType(res.analysis.suggested_incident_type as IncidentType);
      }
      setSeverity(res.analysis.suggested_severity);
      if (!description) {
        setDescription(res.analysis.summary_en);
      }
      if (res.analysis.extracted_location && !address) {
        setAddress(res.analysis.extracted_location);
      }
      if (res.analysis.extracted_city) {
        const matched = regions.find(
          (r) => r.city.toLowerCase() === res.analysis.extracted_city.toLowerCase()
        );
        if (matched) handleCitySelect(matched.city);
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI assistant unavailable.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmitSos = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const payload = {
      incident_type: incidentType,
      severity,
      description,
      affected_people: affectedPeople ? Number(affectedPeople) : null,
      media_items: mediaItems,
      latitude: coords.lat,
      longitude: coords.lng,
      address: address || `${city}, ${province} (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      province,
      district,
      city,
      is_anonymous: isAnonymous,
      reporter_name: isAnonymous ? undefined : reporterName,
      reporter_phone: isAnonymous ? undefined : reporterPhone,
      ai_summary: aiResult?.summary_en || null,
    };

    if (!isOnline) {
      const next = saveOfflineDraft({
        draft_id: `DRAFT-${Date.now()}`,
        created_at: new Date().toISOString(),
        payload,
      });
      setOfflineDrafts(next);
      setSosOpen(false);
      setSubmitError(t.offlineWarning);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        incident: Incident;
        truthful_notice: string;
        possible_duplicate_of: string | null;
      }>('/api/incidents', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onIncidentCreated(res.incident);
      setTrackedId(res.incident.incident_id);
      setSubmissionNotice({
        incidentId: res.incident.incident_id,
        message: res.truthful_notice,
        duplicateOf: res.possible_duplicate_of,
      });
      setSosOpen(false);
      setDescription('');
      setMediaItems([]);
      setAiResult(null);
    } catch (err) {
      // Save locally if network fails mid-request
      const next = saveOfflineDraft({
        draft_id: `DRAFT-${Date.now()}`,
        created_at: new Date().toISOString(),
        payload,
      });
      setOfflineDrafts(next);
      setSubmitError(
        `${err instanceof Error ? err.message : 'Unable to reach dispatch server.'} Draft saved locally — dial 1122 or 16 immediately.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryDraft = async (draft: OfflineDraft) => {
    try {
      const res = await apiFetch<{ incident: Incident; truthful_notice: string; possible_duplicate_of: string | null }>(
        '/api/incidents',
        {
          method: 'POST',
          body: JSON.stringify(draft.payload),
        }
      );
      setOfflineDrafts(removeOfflineDraft(draft.draft_id));
      onIncidentCreated(res.incident);
      setTrackedId(res.incident.incident_id);
      setSubmissionNotice({
        incidentId: res.incident.incident_id,
        message: res.truthful_notice,
        duplicateOf: res.possible_duplicate_of,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Retry failed — call 1122 or 16 directly.');
    }
  };

  const handleCancelIncident = async () => {
    if (!trackedIncident) return;
    try {
      await apiFetch(`/api/incidents/${trackedIncident.incident_id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason || 'Accidental alert reported by citizen' }),
      });
      setShowCancelForm(false);
      setCancelReason('');
      onRefreshData();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to cancel alert.');
    }
  };

  const currentStepIndex = trackedIncident
    ? INCIDENT_STATUS_ORDER.indexOf(trackedIncident.incident_status)
    : -1;

  return (
    <div className="space-y-8">
      {/* Direct Telephone Emergency Alternative Strip */}
      <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs sm:text-sm font-medium text-red-900 dark:text-red-200">
          <PhoneCall className="w-4 h-4 text-[#E52323] shrink-0" />
          <span>{t.directCallBanner}</span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="tel:1122"
            className="px-3 py-1.5 rounded-lg bg-[#E52323] text-white text-xs font-semibold hover:bg-red-700 whitespace-nowrap shrink-0"
          >
            Call 1122
          </a>
          <a
            href="tel:16"
            className="px-3 py-1.5 rounded-lg bg-[#101B2D] text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Call 16
          </a>
        </div>
      </div>

      {/* Offline Draft Queue Warning */}
      {(!isOnline || offlineDrafts.length > 0) && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
          <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
            <WifiOff className="w-5 h-5 shrink-0 text-amber-600 mt-0.5" />
            <div>
              <p className="font-semibold">
                {!isOnline ? t.offlineWarning : `${offlineDrafts.length} Offline Emergency Draft(s) Pending`}
              </p>
              <p className="text-xs opacity-90 mt-0.5">
                App alerts require active internet connectivity. Never wait on an offline draft during an active fire — call 1122 or 16 by phone.
              </p>
            </div>
          </div>
          {isOnline && offlineDrafts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {offlineDrafts.map((d) => (
                <div
                  key={d.draft_id}
                  className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 text-xs"
                >
                  <span className="font-medium">{d.payload.incident_type}</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">{d.payload.city}</span>
                  <button
                    type="button"
                    onClick={() => handleRetryDraft(d)}
                    className="px-2.5 py-1 rounded bg-[#E52323] text-white font-semibold"
                  >
                    Transmit Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setOfflineDrafts(removeOfflineDraft(d.draft_id))}
                    className="text-slate-500 hover:text-slate-800"
                  >
                    Discard
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Primary Hero SOS Anchor */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold tracking-wide text-[#E52323]">
              {t.tagline}
            </p>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              {t.brand}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              {t.sosSubtext}. Every report generates a verifiable incident reference ID and alerts the nearest connected dispatch desk.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={openSosFlow}
              className="w-full min-h-[68px] px-6 py-4 rounded-2xl bg-[#E52323] hover:bg-red-700 active:scale-[0.99] transition-transform text-white font-display font-extrabold text-lg sm:text-xl tracking-wide shadow-lg shadow-red-600/25 flex items-center justify-center gap-3 cursor-pointer"
            >
              <ShieldAlert className="w-7 h-7 shrink-0" />
              <span>{t.sosButton}</span>
            </button>

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              Pressing SOS opens a rapid confirmation screen to verify GPS coordinates and incident severity before transmitting.
            </p>
          </div>
        </div>

        {/* Live Incident Tracker */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{t.liveTracking}</h2>
            <div className="relative flex-1 min-w-[220px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={trackedId}
                onChange={(e) => setTrackedId(e.target.value)}
                placeholder={t.enterRefId}
                aria-label="Incident reference ID"
                className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
            </div>
          </div>

          {submissionNotice && (
            <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Reference: <span className="font-mono">{submissionNotice.incidentId}</span></span>
                </div>
                <button
                  type="button"
                  onClick={() => setSubmissionNotice(null)}
                  className="text-xs text-emerald-800 dark:text-emerald-300 underline"
                >
                  Dismiss
                </button>
              </div>
              <p className="text-xs text-emerald-800 dark:text-emerald-300 leading-relaxed">
                {submissionNotice.message}
              </p>
              {submissionNotice.duplicateOf && (
                <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                  Note: A nearby incident (<span className="font-mono">{submissionNotice.duplicateOf}</span>) is already active within 500m. Dispatchers have been flagged.
                </p>
              )}
            </div>
          )}

          {trackedIncident ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                      {trackedIncident.incident_id}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{lang === 'ur' ? TYPE_LABELS_UR[trackedIncident.incident_type] : trackedIncident.incident_type}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#E52323]">
                      {lang === 'ur' ? SEVERITY_LABELS_UR[trackedIncident.severity] : trackedIncident.severity}
                    </span>
                    {trackedIncident.is_demo && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Demo Record</span>
                      </>
                    )}
                  </div>
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200 mt-1">
                    {trackedIncident.address} ({trackedIncident.city})
                  </p>
                </div>

                {trackedIncident.incident_status !== 'INCIDENT RESOLVED' &&
                  trackedIncident.incident_status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => setShowCancelForm((v) => !v)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {t.cancelIncident}
                    </button>
                  )}
              </div>

              {showCancelForm && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="Reason (e.g. Accidental press, false alarm, fire already out)"
                    className="flex-1 min-w-[200px] px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    onClick={handleCancelIncident}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#E52323] text-white"
                  >
                    Confirm Cancel
                  </button>
                </div>
              )}

              {/* Truthful Status Distinction Callout */}
              {trackedIncident.incident_status === 'ALERT RECEIVED' && (
                <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
                  <strong>Status Truthfulness:</strong> Alert has been received by the app server and routed to nearby station dashboards, but a human dispatcher has <strong>not yet acknowledged or dispatched a vehicle</strong>. Call 1122 if urgent voice contact is needed.
                </div>
              )}

              {trackedIncident.incident_status === 'CANCELLED' ? (
                <div className="p-3 rounded-lg bg-slate-100 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300">
                  Incident cancelled: {trackedIncident.cancellation_reason || 'Accidental alert reported'}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {INCIDENT_STATUS_ORDER.map((step, idx) => {
                    const completed = idx <= currentStepIndex;
                    const active = idx === currentStepIndex;
                    return (
                      <div
                        key={step}
                        className={`px-3 py-2 rounded-lg border text-xs transition-colors ${
                          active
                            ? 'border-[#E52323] bg-red-50/70 dark:bg-red-950/30 text-slate-900 dark:text-white font-semibold'
                            : completed
                            ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        <div className="font-mono text-[10px]">0{idx + 1}</div>
                        <div className="truncate">{tStatus(step, lang)}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300 pt-1">
                <span>
                  Station: <strong>{trackedIncident.assigned_station_name || 'Pending assignment'}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Engine: <strong>{trackedIncident.assigned_vehicle_number || 'Pending dispatch'}</strong>
                </span>
                {trackedEngines[0]?.gps_authorized && trackedEngines[0].current_lat !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-blue-600 dark:text-blue-400 font-medium">
                      Authorized Unit GPS Active ({trackedEngines[0].current_lat.toFixed(4)}, {trackedEngines[0].current_lng?.toFixed(4)})
                    </span>
                  </>
                )}
              </div>

              {(() => {
                const activeDrone = drones.find(
                  (d) => d.assigned_incident_id === trackedIncident.incident_id
                );
                if (!activeDrone) return null;
                return (
                  <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 text-xs space-y-1">
                    <div className="font-semibold text-indigo-950 dark:text-indigo-200">
                      Aerial Rescue Drone Deployed: {activeDrone.callsign} ({activeDrone.status.replaceAll('_', ' ')})
                    </div>
                    <div className="text-indigo-800 dark:text-indigo-300">
                      Instruction: {activeDrone.current_instruction?.replaceAll('_', ' ')} · Fire Intensity:{' '}
                      <strong className="font-mono">{activeDrone.fire_intensity_pct}%</strong> · Thermal Human Signals:{' '}
                      <strong className="font-mono">{activeDrone.detected_humans.length}</strong> · Lives Saved:{' '}
                      <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                        {activeDrone.lives_saved_count}
                      </strong>
                    </div>
                  </div>
                );
              })()}
            </div>
          ) : (
            <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Enter an incident reference ID or press SOS to create a new emergency report.
            </div>
          )}
        </div>
      </section>

      {/* Live Map + Nearby Stations & Hospitals */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8">
          <LiveGISMap
            incidents={incidents}
            stations={nearbyStations}
            engines={trackedEngines}
            drones={drones}
            hospitals={nearbyHospitals}
            regions={regions}
            selectedIncidentId={trackedIncident?.incident_id}
            onSelectIncident={(inc) => setTrackedId(inc.incident_id)}
            showHospitals={true}
            heightClass="h-[440px]"
          />
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Building2 className="w-4 h-4 text-[#E52323]" />
              <h3>{t.nearbyStations}</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {nearbyStations.slice(0, 4).map((st) => (
                <div key={st.station_id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {st.station_name}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {st.distance_km !== undefined ? `${st.distance_km} km` : st.city}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {st.city}, {st.province} · {st.operational_status} · {st.verification_status}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-4 space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
              <Hospital className="w-4 h-4 text-emerald-600" />
              <h3>{t.nearbyHospitals}</h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {nearbyHospitals.slice(0, 3).map((h) => (
                <div key={h.hospital_id} className="py-2.5 first:pt-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">{h.name}</span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 shrink-0">
                      {h.distance_km !== undefined ? `${h.distance_km} km` : h.city}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{h.emergency_note}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* AI Complainant Support & Grievance Resolution Desk */}
      <ComplaintAgentPanel
        lang={lang}
        currentUser={currentUser}
        complaints={complaints}
        regions={regions}
        activeIncidentId={trackedIncident?.incident_id}
        defaultCity={city}
        onComplaintUpdated={onRefreshData}
        onJumpToIncident={(incId) => setTrackedId(incId)}
      />

      {/* Citizen Safety & Fire Preparedness Guide */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-6 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t.safetyTitle}</h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Essential life-safety actions while awaiting verified Rescue 1122 or fire brigade response.
            </p>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Civil Defense &amp; Fire Preparedness Guidance
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-7 space-y-2.5">
            {t.safetyRules.map((rule, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/50"
              >
                <span className="font-mono text-xs font-bold text-[#E52323] pt-0.5 shrink-0">
                  0{idx + 1}
                </span>
                <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">{rule}</p>
              </div>
            ))}
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-100 dark:bg-slate-900">
              <img
                src="/src/assets/images/fire_safety_evacuation_1796647680338.jpg"
                alt="Unobstructed emergency stairwell exit guide"
                referrerPolicy="no-referrer"
                className="w-full h-44 object-cover"
              />
              <div className="p-3">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Use Stairwells, Never Elevators
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Keep exit corridors clear and stay low below smoke layers during evacuation.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-100 dark:bg-slate-900">
              <img
                src="/src/assets/images/electrical_safety_panel_1796647680622.jpg"
                alt="Electrical breaker panel isolation safety"
                referrerPolicy="no-referrer"
                className="w-full h-44 object-cover"
              />
              <div className="p-3">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Electrical &amp; Gas Hazard Isolation
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  Never throw water on electrical panels or transformer fires; keep clear of downed cables.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Rapid SOS Emergency Confirmation Modal */}
      {sosOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-3xl my-auto rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 bg-[#E52323] text-white shrink-0">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5" />
                <h2 className="text-base sm:text-lg font-bold">{t.confirmSosTitle}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSosOpen(false)}
                aria-label="Close SOS confirmation"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg hover:bg-white/15"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitSos} className="p-5 space-y-5 overflow-y-auto">
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                {t.confirmSosNotice}
              </div>

              {submitError && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                  {submitError}
                </div>
              )}

              {/* GPS & Manual Location Pin */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <LocateFixed className="w-4 h-4 text-[#E52323]" />
                    <span>
                      {gpsStatus === 'detecting'
                        ? t.detectingGps
                        : gpsStatus === 'captured'
                        ? `${t.gpsCaptured}: ${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`
                        : t.gpsUnavailable}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={detectGps}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Re-detect GPS
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs font-medium mb-1">City / District</label>
                    <select
                      value={city}
                      onChange={(e) => handleCitySelect(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    >
                      {regions.map((r) => (
                        <option key={r.geo_id} value={r.city}>
                          {r.city} ({r.province})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Province / Region</label>
                    <select
                      value={province}
                      onChange={(e) => setProvince(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    >
                      {PAKISTAN_PROVINCES.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Street / Landmark Address</label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="House, plaza, sector or road..."
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <LiveGISMap
                  incidents={[]}
                  stations={nearbyStations.slice(0, 5)}
                  regions={regions}
                  pickedCoords={coords}
                  onPickLocation={(lat, lng) => {
                    setCoords({ lat, lng });
                    setGpsStatus('captured');
                    setAddress(`Pinned Map Location (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
                  }}
                  heightClass="h-[210px]"
                  centerOverride={[coords.lat, coords.lng]}
                  zoomOverride={13}
                />
              </div>

              {/* Optional AI Bilingual Assistant */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <Sparkles className="w-4 h-4 text-[#E52323]" />
                    <span>{t.aiAssistantTitle}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleVoiceInput}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border flex items-center gap-1.5 ${
                      listening
                        ? 'border-[#E52323] text-[#E52323]'
                        : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {listening ? t.listening : t.speakReport}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{t.aiAssistantHint}</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={aiInput}
                    onChange={(e) => setAiInput(e.target.value)}
                    placeholder="e.g. کراچی صدر میں کپڑے کی دکان میں آگ لگی ہے / Short circuit fire on 3rd floor in Gulberg..."
                    className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={aiLoading || !aiInput.trim()}
                    onClick={handleAiAnalyze}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#101B2D] text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {aiLoading ? 'Analyzing...' : t.analyzeWithAi}
                  </button>
                </div>
                {aiError && <p className="text-xs text-red-600 dark:text-red-400">{aiError}</p>}
                {aiResult && (
                  <div className="p-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1">
                    <div>
                      <strong>AI Summary:</strong> {lang === 'ur' ? aiResult.summary_ur : aiResult.summary_en}
                    </div>
                    {aiResult.missing_details.length > 0 && (
                      <div className="text-amber-700 dark:text-amber-300">
                        <strong>Helpful missing info:</strong> {aiResult.missing_details.join(', ')}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-500">{aiResult.advisory_disclaimer}</div>
                  </div>
                )}
              </div>

              {/* Classification & Severity */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">{t.incidentType}</label>
                  <select
                    value={incidentType}
                    onChange={(e) => setIncidentType(e.target.value as IncidentType)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {INCIDENT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {lang === 'ur' ? TYPE_LABELS_UR[type] : type}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t.severity}</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as Severity)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    {(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as Severity[]).map((s) => (
                      <option key={s} value={s}>
                        {lang === 'ur' ? `${s} (${SEVERITY_LABELS_UR[s]})` : s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">{t.affectedPeople}</label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={affectedPeople}
                    onChange={(e) => setAffectedPeople(e.target.value)}
                    placeholder="0 if unknown"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">{t.description}</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Floor number, trapped people, gas cylinders, access road width..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>

              {/* Media Upload + Privacy */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                <div>
                  <label className="block text-xs font-medium mb-1.5">{t.uploadMedia}</label>
                  <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-900">
                    <Camera className="w-4 h-4 text-slate-500" />
                    <Upload className="w-3.5 h-3.5 text-slate-500" />
                    <span>Select Photos / Short Video ({mediaItems.length}/3)</span>
                    <input
                      type="file"
                      accept="image/*,video/*"
                      multiple
                      onChange={handleFileUpload}
                      className="sr-only"
                    />
                  </label>
                  {mediaItems.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {mediaItems.map((m) => (
                        <div key={m.id} className="text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded flex items-center gap-1.5">
                          <span className="truncate max-w-[120px]">{m.name}</span>
                          <button
                            type="button"
                            onClick={() => setMediaItems((prev) => prev.filter((x) => x.id !== m.id))}
                            className="text-red-500"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isAnonymous}
                      onChange={(e) => setIsAnonymous(e.target.checked)}
                      className="rounded border-slate-300 text-[#E52323]"
                    />
                    <span>{t.anonymousReport}</span>
                  </label>
                  {!isAnonymous && (
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                        placeholder="Your Name"
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                      <input
                        type="tel"
                        value={reporterPhone}
                        onChange={(e) => setReporterPhone(e.target.value)}
                        placeholder="Callback Phone"
                        className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSosOpen(false)}
                  className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 text-sm font-bold rounded-xl bg-[#E52323] text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {submitting ? 'Transmitting Alert...' : t.submitEmergencyAlert}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
