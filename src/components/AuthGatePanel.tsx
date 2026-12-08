import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import {
  AuthBootstrapStatus,
  fetchAuthStatus,
  submitInitialAdminSetup,
  submitLogin,
  submitRegisterOperator,
} from '../services/AuthClient';

interface AuthGatePanelProps {
  onAuthenticated?: () => void;
}

export function AuthGatePanel({ onAuthenticated }: AuthGatePanelProps) {
  const [status, setStatus] = useState<AuthBootstrapStatus | null>(null);
  const [mode, setMode] = useState<'login' | 'register' | 'setup'>('login');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((res) => {
        if (!active) return;
        setStatus(res);
        setMode(res.initialized ? 'login' : 'setup');
      })
      .catch(() => {
        if (!active) return;
        setStatus({ initialized: false, userCount: 0, authenticated: false, user: null });
        setMode('setup');
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'setup') {
        await submitInitialAdminSetup({ email, displayName: displayName || 'Admin Operator', password });
      } else if (mode === 'register') {
        await submitRegisterOperator({ email, displayName: displayName || 'Operator', password });
      } else {
        await submitLogin({ email, password });
      }
      onAuthenticated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-[#0B1220] border border-cyan-500/30 rounded-xl p-6 max-w-lg mx-auto space-y-5">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5 text-cyan-400" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-white">
            {mode === 'setup'
              ? 'Initialize Senorita Admin Session'
              : mode === 'register'
                ? 'Create Isolated Operator Account'
                : 'Authenticate to Autonomous Workspace'}
          </h3>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            {mode === 'setup'
              ? 'First-run workspace bootstrap: claim your local admin credentials to isolate workspace files, browser sessions, memory, and execution approvals.'
              : 'Sign in with your session credentials. Each user workspace, SQLite memory store, and app preview sandbox is strictly isolated.'}
          </p>
        </div>
      </div>

      {status?.initialized && (
        <div className="grid grid-cols-2 gap-2 p-1 bg-[#060A12] border border-slate-800 rounded-lg text-xs">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError(null);
            }}
            className={`py-2 rounded-md font-medium inline-flex items-center justify-center gap-1.5 ${
              mode === 'login' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className={`py-2 rounded-md font-medium inline-flex items-center justify-center gap-1.5 ${
              mode === 'register' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            Register Operator
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs text-slate-400 mb-1">Operator Email</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="operator@local.senorita"
            className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
          />
        </div>

        {mode !== 'login' && (
          <div>
            <label className="block text-xs text-slate-400 mb-1">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={mode === 'setup' ? 'Admin Commander' : 'Workspace Operator'}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
            />
          </div>
        )}

        <div>
          <label className="block text-xs text-slate-400 mb-1">
            Password {mode !== 'login' && '(minimum 8 characters)'}
          </label>
          <input
            type="password"
            required
            minLength={mode === 'login' ? 1 : 8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••••••"
            className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-2.5 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
        >
          <Lock className="w-3.5 h-3.5" />
          {submitting
            ? 'Authenticating...'
            : mode === 'setup'
              ? 'Claim Admin Account & Unlock Workspace'
              : mode === 'register'
                ? 'Register & Start Session'
                : 'Sign In to Workspace'}
        </button>
      </form>
    </div>
  );
}
