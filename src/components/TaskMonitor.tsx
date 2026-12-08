import React from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Square,
  XCircle,
} from 'lucide-react';
import { AGENT_ROLE_LABELS } from '../agent/agents';
import { AgentTaskState, StepStatus } from '../types/agent';

interface TaskMonitorProps {
  task: AgentTaskState | null;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRetry: () => void;
}

function StepIcon({ status }: { status: StepStatus }) {
  if (status === 'completed' || status === 'recovered') {
    return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
  }
  if (status === 'running') {
    return <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />;
  }
  if (status === 'awaiting_approval') {
    return <Shield className="w-4 h-4 text-amber-400 shrink-0" />;
  }
  if (status === 'failed' || status === 'rejected') {
    return <XCircle className="w-4 h-4 text-rose-400 shrink-0" />;
  }
  return <Clock className="w-4 h-4 text-slate-500 shrink-0" />;
}

export function TaskMonitor({ task, onPause, onResume, onStop, onRetry }: TaskMonitorProps) {
  if (!task) {
    return (
      <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-6 text-center text-sm text-slate-400">
        No autonomous task is active yet. Issue any command in natural language or choose a workflow preset below.
      </div>
    );
  }

  const activeStep = task.steps[task.currentStepIndex];
  const completedCount = task.steps.filter(
    (s) => s.status === 'completed' || s.status === 'recovered'
  ).length;
  const failedCount = task.steps.filter((s) => s.status === 'failed' || s.status === 'rejected').length;
  const isActive = task.status === 'running' || task.status === 'planning' || task.status === 'awaiting_approval';

  return (
    <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono uppercase">
              {task.intent.primaryDomain.replace('_', ' ')}
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-200 font-mono uppercase">
              {task.status.replace('_', ' ')}
            </span>
            <span className="text-slate-400 font-mono tabular-nums">
              {(task.elapsedMs / 1000).toFixed(2)}s
            </span>
          </div>
          <h3 className="text-base font-semibold text-white truncate">{task.prompt}</h3>
          <p className="text-xs text-slate-400">{task.intent.summary}</p>
          {task.assignedAgents && task.assignedAgents.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px] font-mono">
              <span className="text-slate-500">Agents:</span>
              {task.assignedAgents.map((role) => (
                <span key={role} className="px-2 py-0.5 rounded bg-[#060A12] border border-slate-800 text-cyan-300">
                  {AGENT_ROLE_LABELS[role] || role}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {task.status === 'running' && (
            <button
              type="button"
              onClick={onPause}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Pause className="w-3.5 h-3.5" />
              Pause
            </button>
          )}
          {task.status === 'paused' && (
            <button
              type="button"
              onClick={onResume}
              className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Resume
            </button>
          )}
          {(isActive || task.status === 'paused') && (
            <button
              type="button"
              onClick={onStop}
              className="px-3 py-1.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 hover:bg-rose-500/30 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <Square className="w-3.5 h-3.5" />
              Stop
            </button>
          )}
          {!isActive && task.status !== 'paused' && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          )}
        </div>
      </div>

      {/* Telemetry Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3">
          <div className="text-slate-400">Active Tool</div>
          <div className="text-cyan-300 font-mono mt-0.5 truncate">
            {activeStep?.toolName || 'idle'}
          </div>
        </div>
        <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3">
          <div className="text-slate-400">Completed Steps</div>
          <div className="text-emerald-400 font-mono tabular-nums mt-0.5">
            {completedCount} / {task.steps.length}
          </div>
        </div>
        <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3">
          <div className="text-slate-400">Failed / Blocked</div>
          <div className="text-rose-400 font-mono tabular-nums mt-0.5">{failedCount}</div>
        </div>
        <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3">
          <div className="text-slate-400">Generated Files</div>
          <div className="text-amber-300 font-mono tabular-nums mt-0.5">
            {task.generatedFiles.length}
          </div>
        </div>
      </div>

      {/* Ordered Execution Plan */}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Execution Plan
        </div>
        <div className="space-y-2">
          {task.steps.map((step) => (
            <div
              key={step.id}
              className="bg-[#060A12] border border-slate-800/90 rounded-lg px-3.5 py-2.5 flex flex-col gap-1"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <StepIcon status={step.status} />
                  <span className="text-xs font-medium text-slate-100 truncate">
                    {step.index + 1}. {step.title}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px] font-mono">
                  {step.agentRole && (
                    <span className="px-1.5 py-0.5 rounded bg-cyan-500/10 text-cyan-300">
                      {step.agentRole}
                    </span>
                  )}
                  <span className="text-slate-400">{step.toolName}</span>
                  <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                    L{step.permissionLevel}
                  </span>
                  {step.approvalId && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                      approved
                    </span>
                  )}
                </div>
              </div>
              {step.observationNote && (
                <p className="text-xs text-emerald-300/90 pl-6">{step.observationNote}</p>
              )}
              {step.error && (
                <p className="text-xs text-rose-400 pl-6">{step.error}</p>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Live Execution Logs */}
      <div className="space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Execution Logs
        </div>
        <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3 max-h-44 overflow-y-auto space-y-1.5 font-mono text-xs">
          {task.logs.map((log) => (
            <div key={log.id} className="flex items-start gap-2">
              <span className="text-slate-500 shrink-0 tabular-nums">
                {new Date(log.timestamp).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </span>
              <span
                className={
                  log.level === 'error'
                    ? 'text-rose-400'
                    : log.level === 'warn'
                      ? 'text-amber-300'
                      : log.level === 'success'
                        ? 'text-emerald-400'
                        : 'text-slate-300'
                }
              >
                {log.message}
              </span>
            </div>
          ))}
        </div>
      </div>

      {task.finalSummary && (
        <div className="bg-cyan-950/25 border border-cyan-500/30 rounded-lg p-3 text-xs text-cyan-100 leading-relaxed">
          {task.finalSummary}
        </div>
      )}
    </div>
  );
}
