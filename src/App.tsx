import {
  Building2,
  Download,
  Flame,
  Languages,
  LogOut,
  Moon,
  Shield,
  Sun,
  Truck,
  UserCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { AuthModal } from './components/AuthModal.tsx';
import { CitizenPortal } from './components/CitizenPortal.tsx';
import { FirefighterPortal } from './components/FirefighterPortal.tsx';
import { NationalAdminDashboard } from './components/NationalAdminDashboard.tsx';
import { StationDashboard } from './components/StationDashboard.tsx';
import { usePWAInstall } from './hooks/usePWAInstall.ts';
import { TRANSLATIONS } from './i18n/translations.ts';
import { apiFetch, setAuthToken, useRealtimeSocket } from './lib/api.ts';
import type {
  AuthUser,
  ComplaintRecord,
  FireEngine,
  FireStation,
  GeoRegion,
  HospitalRecord,
  Incident,
  Language,
  RescueDrone,
  UserRole,
} from './types/pfr.ts';

type PortalView = 'citizen' | 'firefighter' | 'station' | 'admin';

export default function App() {
  const [portal, setPortal] = useState<PortalView>('citizen');
  const [lang, setLang] = useState<Language>('en');
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [showIOSGuide, setShowIOSGuide] = useState<boolean>(false);

  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [stations, setStations] = useState<FireStation[]>([]);
  const [engines, setEngines] = useState<FireEngine[]>([]);
  const [drones, setDrones] = useState<RescueDrone[]>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [hospitals, setHospitals] = useState<HospitalRecord[]>([]);
  const [regions, setRegions] = useState<GeoRegion[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ur' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const fetchAllData = useCallback(async () => {
    try {
      setLoadError(null);
      const [incRes, stnRes, engRes, drnRes, cmpRes, hospRes, geoRes] = await Promise.all([
        apiFetch<{ incidents: Incident[] }>('/api/incidents'),
        apiFetch<{ stations: FireStation[] }>('/api/stations'),
        apiFetch<{ engines: FireEngine[] }>('/api/engines'),
        apiFetch<{ drones: RescueDrone[] }>('/api/drones'),
        apiFetch<{ complaints: ComplaintRecord[] }>('/api/complaints'),
        apiFetch<{ hospitals: HospitalRecord[] }>('/api/hospitals'),
        apiFetch<{ regions: GeoRegion[] }>('/api/geo'),
      ]);
      setIncidents(incRes.incidents);
      setStations(stnRes.stations);
      setEngines(engRes.engines);
      setDrones(drnRes.drones);
      setComplaints(cmpRes.complaints);
      setHospitals(hospRes.hospitals);
      setRegions(geoRes.regions);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to reach emergency dispatch server. Call Rescue 1122 or Fire Brigade 16 directly.'
      );
    }
  }, []);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData, currentUser]);

  const wsConnected = useRealtimeSocket((msg) => {
    if (
      msg.event === 'incident:created' ||
      msg.event === 'incident:updated' ||
      msg.event === 'dispatch:updated' ||
      msg.event === 'vehicle:location' ||
      msg.event === 'drone:updated' ||
      msg.event === 'complaint:created' ||
      msg.event === 'complaint:updated' ||
      msg.event === 'station:updated' ||
      msg.event === 'escalation:triggered'
    ) {
      fetchAllData();
    }
  });

  const handleAuthenticated = (user: AuthUser) => {
    setCurrentUser(user);
    if (user.role === 'firefighter') setPortal('firefighter');
    else if (user.role === 'station_dispatcher') setPortal('station');
    else if (user.role === 'national_admin') setPortal('admin');
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setCurrentUser(null);
  };

  const roleHint: UserRole =
    portal === 'firefighter'
      ? 'firefighter'
      : portal === 'station'
      ? 'station_dispatcher'
      : portal === 'admin'
      ? 'national_admin'
      : 'citizen';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1220] dark:text-slate-100 pb-16 md:pb-0">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-14 bg-white/95 dark:bg-[#101B2D]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setPortal('citizen')}
            className="text-base sm:text-lg font-display font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2 cursor-pointer"
          >
            <img
              src="/src/assets/images/pfr_emblem_seal_1796647680570.jpg"
              alt="Pakistan Fire Rescue seal"
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-md object-cover shrink-0"
            />
            <span>{t.brand}</span>
          </button>

          {/* Zone 2: 4 Single-line Role Portal Nav Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['citizen', t.navCitizen],
                ['firefighter', t.navFirefighter],
                ['station', t.navStation],
                ['admin', t.navAdmin],
              ] as Array<[PortalView, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setPortal(id)}
                className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                  portal === id
                    ? 'border-[#E52323] text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            {currentUser ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0 flex items-center gap-1.5"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="max-w-[120px] truncate">{currentUser.name}</span>
                <LogOut className="w-3.5 h-3.5 text-slate-400" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#101B2D] dark:bg-[#E52323] text-white hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Sign In / Roles
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Workspace Controls Toolbar (Below Header) */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
            <span className="flex items-center gap-1.5 font-medium">
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                aria-hidden="true"
              />
              {wsConnected ? 'Live Dispatch Sync Connected' : 'Reconnecting Dispatch Sync'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-500 dark:text-slate-400">{t.sandboxBanner}</span>
          </div>

          <div className="flex items-center gap-2">
            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={install}
                className="px-3 py-1.5 rounded-lg bg-[#E52323] text-white font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Install App
              </button>
            )}
            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-medium whitespace-nowrap shrink-0"
              >
                Install on iOS
              </button>
            )}

            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'ur' : 'en'))}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Languages className="w-3.5 h-3.5" />
              {lang === 'en' ? 'اردو (RTL)' : 'English (LTR)'}
            </button>

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label="Toggle dark mode"
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loadError && (
          <div className="mb-6 p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-xs sm:text-sm text-red-800 dark:text-red-200">
            <strong>Backend Connection Notice:</strong> {loadError} If this is an active emergency, dial <strong>1122</strong> or <strong>16</strong> immediately.
          </div>
        )}

        {portal === 'citizen' && (
          <CitizenPortal
            lang={lang}
            currentUser={currentUser}
            incidents={incidents}
            stations={stations}
            drones={drones}
            complaints={complaints}
            hospitals={hospitals}
            regions={regions}
            onIncidentCreated={() => fetchAllData()}
            onRefreshData={fetchAllData}
          />
        )}

        {portal === 'firefighter' && (
          <FirefighterPortal
            currentUser={currentUser}
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            onRequestAuth={() => setAuthModalOpen(true)}
            onRefreshData={fetchAllData}
          />
        )}

        {portal === 'station' && (
          <StationDashboard
            currentUser={currentUser}
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            complaints={complaints}
            onRequestAuth={() => setAuthModalOpen(true)}
            onRefreshData={fetchAllData}
          />
        )}

        {portal === 'admin' && (
          <NationalAdminDashboard
            currentUser={currentUser}
            incidents={incidents}
            stations={stations}
            engines={engines}
            drones={drones}
            complaints={complaints}
            regions={regions}
            onRequestAuth={() => setAuthModalOpen(true)}
            onRefreshData={fetchAllData}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#101B2D] py-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>Pakistan Fire Rescue Platform · Emergency Coordination Architecture</span>
          <span>For direct national emergency voice dispatch, call 1122 (Rescue) or 16 (Fire Brigade).</span>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#101B2D]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4">
        {(
          [
            ['citizen', t.navCitizen, Flame],
            ['firefighter', t.navFirefighter, Truck],
            ['station', t.navStation, Building2],
            ['admin', t.navAdmin, Shield],
          ] as Array<[PortalView, string, React.ComponentType<{ className?: string }>]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPortal(id)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
              portal === id ? 'text-[#E52323]' : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span className="truncate max-w-[76px]">{label}</span>
          </button>
        ))}
      </nav>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
        defaultRoleHint={roleHint}
      />

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Install on iPhone / iPad</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              1. Tap the <strong>Share</strong> button in Safari.<br />
              2. Scroll down and select <strong>Add to Home Screen</strong> for offline emergency access.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2 rounded-lg bg-[#101B2D] text-white text-xs font-semibold"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
