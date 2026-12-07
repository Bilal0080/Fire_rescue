import { KeyRound, ShieldCheck, UserPlus, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import type { AuthUser, UserRole } from '../types/pfr.ts';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
  defaultRoleHint?: UserRole;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onAuthenticated, defaultRoleHint }) => {
  const [tab, setTab] = useState<'sandbox' | 'login' | 'register' | 'claim'>('sandbox');
  const [hasClaimedAdmin, setHasClaimedAdmin] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPrompt, setMfaPrompt] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    apiFetch<{ has_claimed_admin: boolean }>('/api/auth/status')
      .then((res) => setHasClaimedAdmin(res.has_claimed_admin))
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSandboxSwitch = async (role: UserRole, code?: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; user?: AuthUser; mfa_required?: boolean; message?: string }>(
        '/api/auth/demo-login',
        {
          method: 'POST',
          body: JSON.stringify({ role, mfa_code: code }),
        }
      );
      if (res.mfa_required) {
        setMfaPrompt(res.message || 'Enter MFA verification code (Sandbox code: 112200).');
        setLoading(false);
        return;
      }
      if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch demo account.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; user?: AuthUser; mfa_required?: boolean; message?: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password, mfa_code: mfaCode || undefined }),
        }
      );
      if (res.mfa_required) {
        setMfaPrompt(res.message || 'Enter your 6-digit MFA code.');
        setLoading(false);
        return;
      }
      if (res.token && res.user) {
        setAuthToken(res.token);
        onAuthenticated(res.user);
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, phone, email, password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser; initial_mfa_code: string }>(
        '/api/auth/admin-bootstrap',
        {
          method: 'POST',
          body: JSON.stringify({ name, phone, email, password }),
        }
      );
      setAuthToken(res.token);
      onAuthenticated(res.user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin setup failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#101B2D] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#E52323]" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Account &amp; Role Access
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setTab('sandbox');
                setMfaPrompt(null);
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                tab === 'sandbox'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Demo Sandbox Roles
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setMfaPrompt(null);
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                tab === 'login'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                tab === 'register'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Citizen Sign Up
            </button>
            {!hasClaimedAdmin && (
              <button
                type="button"
                onClick={() => {
                  setTab('claim');
                  setError(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                  tab === 'claim'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Claim Admin
              </button>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {tab === 'sandbox' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Select a clearly labeled fictional sandbox account to test role-based emergency workflows. Citizens can always report SOS emergencies without signing in.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    ['citizen', 'Citizen Demo', 'SOS reporting, tracking & safety'],
                    ['firefighter', 'Firefighter Demo', 'Karachi Unit PFR-KHI-101 & GPS'],
                    ['station_dispatcher', 'Station Dispatcher Demo', 'Acknowledge, assign & escalate'],
                    ['national_admin', 'National Admin Demo', 'MFA Protected (Code: 112200)'],
                  ] as Array<[UserRole, string, string]>
                ).map(([role, label, desc]) => (
                  <button
                    key={role}
                    type="button"
                    disabled={loading}
                    onClick={() => handleSandboxSwitch(role)}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      defaultRoleHint === role
                        ? 'border-[#E52323] bg-red-50/40 dark:bg-red-950/20'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{label}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
                  </button>
                ))}
              </div>

              {mfaPrompt && (
                <div className="p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <KeyRound className="w-4 h-4" />
                    <span>{mfaPrompt}</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="Enter 6-digit MFA code (112200)"
                      className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleSandboxSwitch('national_admin', mfaCode)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#E52323] text-white hover:bg-red-700 whitespace-nowrap shrink-0"
                    >
                      Verify MFA
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              {mfaPrompt && (
                <div>
                  <label className="block text-xs font-medium text-amber-700 dark:text-amber-300 mb-1">{mfaPrompt}</label>
                  <input
                    type="text"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="6-digit MFA code"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-amber-300 dark:border-amber-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#101B2D] dark:bg-[#E52323] text-white hover:opacity-95"
              >
                {loading ? 'Verifying...' : 'Sign In'}
              </button>
            </form>
          )}

          {tab === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+92-3XX-XXXXXXX"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Password (min 6 chars)</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#E52323] text-white hover:bg-red-700 flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" />
                {loading ? 'Creating account...' : 'Create Citizen Account'}
              </button>
            </form>
          )}

          {tab === 'claim' && !hasClaimedAdmin && (
            <form onSubmit={handleAdminClaim} className="space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                First-run setup: Claim the primary non-demo National Admin account for production operations.
              </p>
              <input
                type="text"
                required
                placeholder="Administrator Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <input
                type="email"
                required
                placeholder="Official Email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Strong Password (min 8 chars)"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 text-sm font-semibold rounded-lg bg-[#101B2D] text-white"
              >
                Claim National Admin Account
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
