import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ClipboardList,
  Mic,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { TRANSLATIONS } from '../i18n/translations.ts';
import { apiFetch } from '../lib/api.ts';
import {
  PAKISTAN_PROVINCES,
  type AgentChatMessage,
  type AuthUser,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintRecord,
  type GeoRegion,
  type Language,
} from '../types/pfr.ts';

interface ComplaintAgentPanelProps {
  lang: Language;
  currentUser: AuthUser | null;
  complaints: ComplaintRecord[];
  regions: GeoRegion[];
  activeIncidentId?: string;
  defaultCity?: string;
  onComplaintUpdated: () => void;
  onJumpToIncident?: (incidentId: string) => void;
}

const CATEGORY_LABELS: Record<ComplaintCategory, { en: string; ur: string }> = {
  RESPONSE_DELAY: { en: 'Response Delay', ur: 'ریسکیو میں تاخیر' },
  FIRE_HAZARD_VIOLATION: { en: 'Fire Hazard / Blocked Exit', ur: 'آگ کا خطرہ / بند راستہ' },
  DISPATCH_CONDUCT: { en: 'Dispatch / Staff Conduct', ur: 'عملے کا رویہ' },
  EQUIPMENT_OR_HYDRANT: { en: 'Hydrant / Equipment Issue', ur: 'ہائیڈرنٹ یا آلات کی خرابی' },
  FALSE_STATUS_DISPUTE: { en: 'Status Accuracy Dispute', ur: 'غلط اسٹیٹس کی شکایت' },
  GENERAL_GRIEVANCE: { en: 'General Grievance', ur: 'عمومی شکایت' },
};

export const ComplaintAgentPanel: React.FC<ComplaintAgentPanelProps> = ({
  lang,
  currentUser,
  complaints,
  regions,
  activeIncidentId,
  defaultCity,
  onComplaintUpdated,
  onJumpToIncident,
}) => {
  const t = TRANSLATIONS[lang];
  const [tab, setTab] = useState<'agent' | 'form'>('agent');

  // Agent chat state
  const [messages, setMessages] = useState<AgentChatMessage[]>([
    {
      role: 'assistant',
      text:
        lang === 'ur'
          ? 'السلام علیکم! میں پاکستان فائر ریسکیو کا AI شکایت و امدادی ایجنٹ ہوں۔ میں آپ کے واقعے کا اسٹیٹس چیک کرنے، رسپانس میں تاخیر یا حفاظتی خطرات کی باقاعدہ شکایت درج کرنے، اور فوری پیروی میں مدد کر سکتا ہوں۔ نوٹ: اگر اس وقت کہیں آگ لگی ہوئی ہے تو فوراً 1122 یا 16 پر کال کریں۔'
          : 'Assalam-o-Alaikum. I am the Pakistan Fire Rescue Complainant AI Agent. I can check live incident dispatch status, file formal grievances for delayed response or fire-safety hazards, and escalate urgent complaints. Note: If there is an active fire right now, dial 1122 or 16 immediately and use the SOS button.',
      timestamp: new Date().toISOString(),
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  // Manual filing form state
  const [category, setCategory] = useState<ComplaintCategory>('RESPONSE_DELAY');
  const [priority, setPriority] = useState<ComplaintPriority>('HIGH');
  const [city, setCity] = useState(defaultCity || 'Lahore');
  const [province, setProvince] = useState('Punjab');
  const [incidentId, setIncidentId] = useState(activeIncidentId || '');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [complainantName, setComplainantName] = useState(currentUser?.name || '');
  const [complainantPhone, setComplainantPhone] = useState(currentUser?.phone || '');
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formFeedback, setFormFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // Complaint tracker search
  const [searchQuery, setSearchQuery] = useState('');

  const filteredComplaints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return complaints.slice(0, 8);
    return complaints.filter(
      (c) =>
        c.complaint_id.toLowerCase().includes(q) ||
        (c.incident_id || '').toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q)
    );
  }, [complaints, searchQuery]);

  const sendToAgent = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || agentLoading) return;

    const userMsg: AgentChatMessage = {
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setChatInput('');
    setAgentError(null);
    setAgentLoading(true);

    try {
      const res = await apiFetch<{
        reply: string;
        actions_taken: Array<{ tool: string; summary: string }>;
        complaint_id: string | null;
        incident_id: string | null;
      }>('/api/agent/complaint', {
        method: 'POST',
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          lang,
          incident_id: activeIncidentId,
          city: defaultCity || city,
        }),
      });

      const assistantMsg: AgentChatMessage = {
        role: 'assistant',
        text: res.reply,
        actions: res.actions_taken,
        complaintId: res.complaint_id || undefined,
        incidentId: res.incident_id || undefined,
        timestamp: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (res.actions_taken.some((a) => a.tool === 'file_complaint' || a.tool === 'escalate_complaint')) {
        onComplaintUpdated();
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Unable to reach Complainant AI Agent.');
    } finally {
      setAgentLoading(false);
    }
  };

  const handleVoicePrompt = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRec) {
      setAgentError('Voice recognition is unavailable in this browser. Type your message in Urdu or English.');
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
    setAgentError(null);
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || '';
      setChatInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleCityChange = (selectedCity: string) => {
    setCity(selectedCity);
    const match = regions.find((r) => r.city === selectedCity);
    if (match) setProvince(match.province);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormFeedback(null);
    setFormSubmitting(true);
    try {
      const res = await apiFetch<{ complaint: ComplaintRecord }>('/api/complaints', {
        method: 'POST',
        body: JSON.stringify({
          incident_id: incidentId.trim() || null,
          category,
          priority,
          city,
          province,
          subject,
          description,
          is_anonymous: isAnonymous,
          complainant_name: isAnonymous ? undefined : complainantName,
          complainant_phone: isAnonymous ? undefined : complainantPhone,
        }),
      });
      setFormFeedback(`Complaint ${res.complaint.complaint_id} submitted (${res.complaint.status}).`);
      setSubject('');
      setDescription('');
      onComplaintUpdated();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit complaint.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const starterPrompts =
    lang === 'ur'
      ? [
          'واقعہ PFR-2026-000002 کی صورتحال چیک کریں، ابھی تک گاڑی نہیں پہنچی',
          'کراچی صدر میں کمرشل مارکیٹ کا ایمرجنسی ایگزٹ بند ہے، شکایت درج کریں',
          'شکایت CMP-2026-000001 کا موجودہ اسٹیٹس بتائیں',
        ]
      : [
          'Check incident PFR-2026-000002 — why has no fire engine arrived yet?',
          'File a complaint about a locked fire exit stairwell in a Lahore plaza',
          'Check status of complaint CMP-2026-000001',
        ];

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#E52323]">
            <Bot className="w-4 h-4" />
            <span>Bilingual AI Complainant Desk · Urdu &amp; English</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t.complaintAgentTitle}</h2>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.complaintAgentSubtitle}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 shrink-0">
          <button
            type="button"
            onClick={() => setTab('agent')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'agent'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#E52323]" />
            <span>AI Agent Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('form')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 cursor-pointer ${
              tab === 'form'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            <span>Direct Complaint Form</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: AI Agent Conversation or Direct Form */}
        <div className="lg:col-span-7 space-y-4">
          {tab === 'agent' ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col">
              {/* Quick starter prompts */}
              <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={agentLoading}
                    onClick={() => sendToAgent(prompt)}
                    className="text-left px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-[#E52323] disabled:opacity-50 cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {/* Message thread */}
              <div className="p-4 space-y-3 max-h-[340px] overflow-y-auto">
                {messages.map((msg, idx) => (
                  <div
                    key={`${msg.timestamp}-${idx}`}
                    className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap ${
                        msg.role === 'user'
                          ? 'bg-[#101B2D] text-white'
                          : 'bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {msg.actions && msg.actions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                        {msg.actions.map((act, aIdx) => (
                          <span
                            key={`${act.tool}-${aIdx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                          >
                            <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            {act.summary}
                          </span>
                        ))}
                        {msg.incidentId && onJumpToIncident && (
                          <button
                            type="button"
                            onClick={() => onJumpToIncident(msg.incidentId!)}
                            className="px-2 py-0.5 rounded border border-[#E52323]/40 text-[#E52323] font-mono hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            Track {msg.incidentId}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {agentLoading && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 italic">{t.thinking}</div>
                )}
              </div>

              {agentError && (
                <div className="mx-4 mb-3 p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{agentError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('form')}
                    className="underline font-semibold shrink-0 cursor-pointer"
                  >
                    Use Direct Form
                  </button>
                </div>
              )}

              {/* Input bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendToAgent(chatInput);
                }}
                className="p-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap sm:flex-nowrap items-center gap-2 bg-white dark:bg-slate-950 rounded-b-xl"
              >
                <button
                  type="button"
                  onClick={handleVoicePrompt}
                  aria-label="Voice input for complaint"
                  className={`px-2.5 py-2 rounded-lg border text-xs flex items-center gap-1 shrink-0 cursor-pointer ${
                    listening
                      ? 'border-[#E52323] text-[#E52323]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{listening ? t.listening : t.speakReport}</span>
                </button>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder={t.complaintInputPlaceholder}
                  className="flex-1 min-w-[180px] px-3 py-2 text-xs sm:text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={agentLoading || !chatInput.trim()}
                  className="px-4 py-2 rounded-lg bg-[#E52323] hover:bg-red-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t.sendMessage}</span>
                </button>
              </form>
            </div>
          ) : (
            <form
              onSubmit={handleManualSubmit}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3"
            >
              {formFeedback && (
                <div className="p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{formFeedback}</span>
                </div>
              )}
              {formError && (
                <div className="p-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Complaint Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(Object.keys(CATEGORY_LABELS) as ComplaintCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat][lang]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {(['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as ComplaintPriority[]).map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">City</label>
                  <select
                    value={city}
                    onChange={(e) => handleCityChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {regions.map((r) => (
                      <option key={r.geo_id} value={r.city}>
                        {r.city}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Province</label>
                  <select
                    value={province}
                    onChange={(e) => setProvince(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {PAKISTAN_PROVINCES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Related Incident ID (optional)</label>
                  <input
                    type="text"
                    value={incidentId}
                    onChange={(e) => setIncidentId(e.target.value)}
                    placeholder="PFR-2026-000002"
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Complaint Subject</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Brief summary of the grievance or fire-safety hazard"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Full Details</label>
                <textarea
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide exact building/plaza address, timeline of delay, or safety issue..."
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    className="rounded border-slate-300 text-[#E52323]"
                  />
                  <span>Submit anonymously</span>
                </label>
                {!isAnonymous && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={complainantName}
                      onChange={(e) => setComplainantName(e.target.value)}
                      placeholder="Your Name"
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      type="tel"
                      value={complainantPhone}
                      onChange={(e) => setComplainantPhone(e.target.value)}
                      placeholder="Callback Phone"
                      className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={formSubmitting}
                  className="px-4 py-2 rounded-lg bg-[#E52323] hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {formSubmitting ? 'Submitting...' : 'Submit Formal Complaint'}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Live Complaint Tracker & Resolution Status */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t.activeComplaintsTitle}</h3>
            <div className="relative w-full sm:w-48">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search CMP- or city..."
                aria-label="Search complaints"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {filteredComplaints.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No matching complaints found.</p>
            ) : (
              filteredComplaints.map((c) => (
                <div
                  key={c.complaint_id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{c.complaint_id}</span>
                    <span
                      className={`font-mono font-semibold ${
                        c.status === 'RESOLVED'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : c.status === 'ESCALATED'
                          ? 'text-[#E52323]'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {c.status.replaceAll('_', ' ')}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{c.subject}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {c.city} · {CATEGORY_LABELS[c.category]?.[lang] || c.category} · Priority: {c.priority}
                    {c.incident_id ? ` · Ref: ${c.incident_id}` : ''}
                  </div>
                  {c.resolution_notes && (
                    <div className="text-[11px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-800">
                      {c.resolution_notes}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
