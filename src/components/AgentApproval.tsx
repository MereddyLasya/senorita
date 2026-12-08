import React from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, XCircle } from 'lucide-react';
import { PendingApprovalRequest } from '../types/agent';
import { PERMISSION_LABELS } from '../agent/PermissionManager';

interface AgentApprovalProps {
  pending: PendingApprovalRequest;
  onApprove: () => void;
  onReject: () => void;
}

export function AgentApproval({ pending, onApprove, onReject }: AgentApprovalProps) {
  const meta = PERMISSION_LABELS[pending.permissionLevel];
  const isLevel4 = pending.permissionLevel === 4;

  return (
    <div
      className={`rounded-xl border p-5 space-y-4 ${
        isLevel4
          ? 'bg-rose-950/25 border-rose-500/40'
          : 'bg-amber-950/20 border-amber-500/40'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
              isLevel4 ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            {isLevel4 ? <ShieldAlert className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-amber-300">
              {meta.title}
            </div>
            <h3 className="text-sm font-semibold text-white mt-0.5">
              Permission Required: {pending.toolName}
            </h3>
            <p className="text-xs text-slate-300 mt-1">{pending.reason}</p>
          </div>
        </div>
      </div>

      <pre className="bg-[#060A12] border border-slate-800 rounded-lg p-3 text-xs font-mono text-cyan-200 overflow-x-auto max-h-40">
        {pending.argsPreview}
      </pre>

      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={onApprove}
          className="px-4 py-2 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <CheckCircle2 className="w-4 h-4" />
          Approve &amp; Continue
        </button>
        <button
          type="button"
          onClick={onReject}
          className="px-4 py-2 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30 text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <XCircle className="w-4 h-4" />
          Reject Action
        </button>
      </div>
    </div>
  );
}
