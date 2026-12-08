import React, { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FolderKanban,
  FolderPlus,
  Globe,
  Monitor,
  Play,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  AgentTaskState,
  GeneratedFileItem,
  LocalAIProviderState,
  MemoryStateSnapshot,
} from '../types/agent';
import { agentCore, ResumableTaskSummary } from '../agent/AgentCore';
import { localAIService } from '../services/LocalAIService';
import { memoryManager } from '../agent/MemoryManager';
import { executeFileTool } from '../tools/FileTool';
import { executeComputerTool, probeDesktopCompanionStatus } from '../tools/ComputerTool';
import { ResearchToolResult } from '../tools/ResearchTool';
import { getAuthSnapshot, subscribeAuthState } from '../services/AuthClient';
import { downloadAuthenticatedUrl, WorkspaceEntry } from '../services/WorkspaceService';
import { TaskMonitor } from './TaskMonitor';
import { AgentApproval } from './AgentApproval';
import { GeneratedFiles } from './GeneratedFiles';
import { AuthGatePanel } from './AuthGatePanel';

interface AgentWorkspaceProps {
  task: AgentTaskState | null;
  ollamaEndpoint: string;
  ollamaModel: string;
  useOllama: boolean;
  onUpdateOllamaConfig: (patch: { ollamaEndpoint?: string; ollamaModel?: string; useOllama?: boolean }) => void;
  onRunAgentPrompt: (prompt: string) => void;
  onResumeInterruptedTask?: (taskId: string) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onRetry: () => void;
  onApprove: () => void;
  onReject: () => void;
}

type AgentSubTab = 'mission' | 'provider' | 'files' | 'memory';

export function AgentWorkspace({
  task,
  ollamaEndpoint,
  ollamaModel,
  useOllama,
  onUpdateOllamaConfig,
  onRunAgentPrompt,
  onResumeInterruptedTask,
  onPause,
  onResume,
  onStop,
  onRetry,
  onApprove,
  onReject,
}: AgentWorkspaceProps) {
  const [authState, setAuthState] = useState(() => getAuthSnapshot());
  const [subTab, setSubTab] = useState<AgentSubTab>('mission');
  const [promptInput, setPromptInput] = useState('');
  const [providerStatus, setProviderStatus] = useState<LocalAIProviderState | null>(null);
  const [probingProvider, setProbingProvider] = useState(false);

  const [memoryState, setMemoryState] = useState<MemoryStateSnapshot | null>(null);
  const [workspaceEntries, setWorkspaceEntries] = useState<WorkspaceEntry[]>([]);
  const [resumableTasks, setResumableTasks] = useState<ResumableTaskSummary[]>([]);
  const [currentFolder, setCurrentFolder] = useState('');
  const [newFolderName, setNewFolderName] = useState('');
  const [previewModal, setPreviewModal] = useState<{
    url: string;
    title: string;
    separateOriginUrl?: string;
  } | null>(null);
  const [computerInfo, setComputerInfo] = useState<string | null>(null);
  const [companionStatus, setCompanionStatus] = useState<{
    connected: boolean;
    endpoint: string;
  } | null>(null);

  useEffect(() => {
    return subscribeAuthState(() => {
      setAuthState(getAuthSnapshot());
    });
  }, []);

  const refreshProvider = useCallback(async () => {
    if (!authState.token) return;
    setProbingProvider(true);
    try {
      const [status, comp] = await Promise.all([
        localAIService.inspectProvider(ollamaEndpoint),
        probeDesktopCompanionStatus(),
      ]);
      setProviderStatus(status);
      setCompanionStatus(comp);
      if (status.recommendedModel && !ollamaModel) {
        onUpdateOllamaConfig({ ollamaModel: status.recommendedModel });
      }
    } catch {
      // ignore
    } finally {
      setProbingProvider(false);
    }
  }, [authState.token, ollamaEndpoint, ollamaModel, onUpdateOllamaConfig]);

  const refreshMemoryAndFiles = useCallback(async () => {
    if (!authState.token) return;
    try {
      const [mem, filesRes, resumable] = await Promise.all([
        memoryManager.fetchState(),
        executeFileTool({ action: 'list', area: 'files', path: currentFolder }),
        agentCore.fetchResumableTasks(),
      ]);
      setMemoryState(mem);
      setWorkspaceEntries(filesRes.entries || []);
      setResumableTasks(resumable);
    } catch {
      // ignore
    }
  }, [authState.token, currentFolder]);

  useEffect(() => {
    if (!authState.token) return;
    refreshProvider();
    refreshMemoryAndFiles();
  }, [authState.token, refreshProvider, refreshMemoryAndFiles, task?.status]);

  const allFiles: GeneratedFileItem[] = React.useMemo(() => {
    const map = new Map<string, GeneratedFileItem>();
    for (const f of task?.generatedFiles || []) {
      map.set(f.id, f);
    }
    for (const a of memoryState?.artifacts || []) {
      if (!map.has(a.id)) {
        map.set(a.id, {
          ...a,
          downloadUrl: `/api/workspace/download?area=${encodeURIComponent(a.area)}&path=${encodeURIComponent(a.relativePath)}`,
        });
      }
    }
    return Array.from(map.values());
  }, [memoryState?.artifacts, task?.generatedFiles]);

  // Extract latest browser result if present
  const latestBrowserOutput = React.useMemo(() => {
    if (!task) return null;
    for (let i = task.steps.length - 1; i >= 0; i--) {
      const st = task.steps[i];
      if (st.toolName.startsWith('browser_') && st.output) {
        return st.output as {
          url?: string;
          title?: string;
          textExcerpt?: string;
          links?: Array<{ text: string; href: string }>;
          screenshotUrl?: string;
        };
      }
    }
    return null;
  }, [task]);

  // Extract latest research verification matrix if present
  const latestResearchOutput = React.useMemo<ResearchToolResult | null>(() => {
    if (!task) return null;
    for (let i = task.steps.length - 1; i >= 0; i--) {
      const st = task.steps[i];
      if (st.toolName === 'research_run' && st.output) {
        return st.output as unknown as ResearchToolResult;
      }
    }
    return null;
  }, [task]);

  const acceptancePresets = [
    'Open YouTube and search for React tutorials',
    'Create a 20-page professional PDF about artificial intelligence',
    'Create an Excel spreadsheet with a monthly expense calculator',
    'Build a responsive React portfolio website and launch its preview',
    'Build a Node.js Express REST API app with functional tests',
    'Build a Python task tracker module with unittest suite',
    'Research five project management tools and create a comparison report in PDF',
    'Create a 12-slide PowerPoint presentation about space exploration',
    'Create a folder called alpha-launch and organize authorized project files',
  ];

  if (!authState.user || !authState.token) {
    return (
      <div className="space-y-6 py-4">
        <div className="text-center space-y-1">
          <h2 className="text-xl font-semibold text-white inline-flex items-center gap-2">
            <Bot className="w-5 h-5 text-cyan-400" />
            Autonomous Agent Command Center
          </h2>
          <p className="text-sm text-slate-400">
            Per-user isolated execution, server-verified permissions, SSRF-protected browser tools, and sandboxed previews
          </p>
        </div>
        <AuthGatePanel onAuthenticated={refreshMemoryAndFiles} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-cyan-400" />
            Autonomous Agent Command Center
          </h2>
          <p className="text-sm text-slate-400">
            Multi-agent orchestration, isolated preview origins, Desktop Companion control, and per-user SQLite auditability
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B1220] border border-slate-800 rounded-lg">
          {(
            [
              { id: 'mission', label: 'Task Dashboard' },
              { id: 'provider', label: 'AI & Desktop Host' },
              { id: 'files', label: 'Workspace Files' },
              { id: 'memory', label: 'Memory & Security Audit' },
            ] as Array<{ id: AgentSubTab; label: string }>
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                subTab === t.id
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'mission' && (
        <div className="space-y-6">
          {/* Resumable Interrupted Tasks */}
          {resumableTasks.length > 0 && (
            <div className="bg-amber-950/20 border border-amber-500/35 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-semibold text-amber-300 uppercase tracking-wider">
                Resumable Interrupted Tasks ({resumableTasks.length})
              </div>
              <div className="space-y-2">
                {resumableTasks.slice(0, 3).map((rt) => (
                  <div
                    key={rt.taskId}
                    className="flex flex-wrap items-center justify-between gap-3 bg-[#060A12] border border-slate-800 rounded-lg px-3.5 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="text-white font-medium truncate">{rt.prompt}</div>
                      <div className="text-slate-400 font-mono">
                        Status: {rt.status} · Step {rt.currentStepIndex + 1} · Updated {new Date(rt.updatedAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onResumeInterruptedTask?.(rt.taskId)}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 font-semibold inline-flex items-center gap-1.5 shrink-0"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Resume Task
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Task Launcher */}
          <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!promptInput.trim()) return;
                onRunAgentPrompt(promptInput.trim());
                setPromptInput('');
              }}
              className="flex flex-col sm:flex-row gap-2"
            >
              <input
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder='Describe any autonomous task (e.g., "Build a Node.js API app", "Research top 5 AI tools and make a PDF")...'
                className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
              />
              <button
                type="submit"
                disabled={!promptInput.trim()}
                className="px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                Run Autonomous Task
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {acceptancePresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => onRunAgentPrompt(preset)}
                  className="px-2.5 py-1 rounded-md bg-[#060A12] border border-slate-800 hover:border-cyan-500/40 text-xs text-slate-300 hover:text-cyan-200 transition-colors text-left"
                >
                  <Sparkles className="w-3 h-3 inline mr-1 text-cyan-400" />
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {task?.pendingApproval && (
            <AgentApproval
              pending={task.pendingApproval}
              onApprove={onApprove}
              onReject={onReject}
            />
          )}

          <TaskMonitor
            task={task}
            onPause={onPause}
            onResume={onResume}
            onStop={onStop}
            onRetry={onRetry}
          />

          {/* Research Verification Matrix */}
          {latestResearchOutput && (
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Research Source Verification Matrix
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                    {latestResearchOutput.verifiedCount} Full Verified
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">
                    {latestResearchOutput.snippetOnlyCount} Snippet-Only
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300">
                    {latestResearchOutput.unavailableCount} Unavailable
                  </span>
                </div>
              </div>

              <div className="space-y-2 max-h-72 overflow-y-auto">
                {latestResearchOutput.sources.map((src, idx) => (
                  <div
                    key={`${src.requestedUrl}-${idx}`}
                    className="p-3 rounded-lg bg-[#060A12] border border-slate-800 space-y-1 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <a
                        href={src.finalUrl || src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-cyan-300 hover:underline truncate"
                      >
                        {src.title}
                      </a>
                      <div className="flex items-center gap-2 font-mono text-[11px] shrink-0">
                        <span
                          className={
                            src.status === 'fetched'
                              ? 'text-emerald-400'
                              : src.status === 'snippet_only'
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }
                        >
                          {src.status.toUpperCase()}
                        </span>
                        <span className="text-slate-400">
                          HTTP {src.httpStatus ?? 'N/A'} · {src.reliability}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      {src.finalUrl || src.requestedUrl}
                    </div>
                    <p className="text-slate-300">
                      {src.failureReason ? `Retrieval Note: ${src.failureReason}` : src.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Live Browser Snapshot Panel */}
          {latestBrowserOutput && (
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Playwright Browser Observation: {latestBrowserOutput.title || latestBrowserOutput.url}
                  </h3>
                </div>
                {latestBrowserOutput.url && (
                  <a
                    href={latestBrowserOutput.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                  >
                    Open Source URL
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {latestBrowserOutput.screenshotUrl && (
                <img
                  src={latestBrowserOutput.screenshotUrl}
                  alt="Playwright browser capture"
                  className="w-full max-h-72 object-cover rounded-lg border border-slate-800"
                />
              )}

              {latestBrowserOutput.links && latestBrowserOutput.links.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-400">Extracted Links / Results</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                    {latestBrowserOutput.links.slice(0, 8).map((l, idx) => (
                      <a
                        key={`${l.href}-${idx}`}
                        href={l.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2.5 rounded-lg bg-[#060A12] border border-slate-800 hover:border-cyan-500/40 text-xs text-cyan-200 truncate"
                      >
                        {l.text || l.href}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Live Isolated App Preview Frame */}
          {previewModal && (
            <div className="bg-[#0B1220] border border-cyan-500/40 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm font-semibold text-white">
                  Isolated Sandboxed Preview · {previewModal.title}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {previewModal.separateOriginUrl && (
                    <a
                      href={previewModal.separateOriginUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs inline-flex items-center gap-1"
                    >
                      Separate Origin (3001) <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={previewModal.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1 rounded bg-slate-800 text-cyan-300 text-xs inline-flex items-center gap-1"
                  >
                    Open Tab <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setPreviewModal(null)}
                    className="px-2.5 py-1 rounded bg-slate-800 text-slate-300 text-xs"
                  >
                    Close
                  </button>
                </div>
              </div>
              <iframe
                title={previewModal.title}
                src={previewModal.url}
                sandbox="allow-scripts allow-forms"
                className="w-full h-[460px] bg-white border-0"
              />
            </div>
          )}

          <GeneratedFiles
            files={allFiles}
            onPreviewApp={(url, title, separateOriginUrl) =>
              setPreviewModal({ url, title, separateOriginUrl })
            }
          />
        </div>
      )}

      {subTab === 'provider' && (
        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400" />
                Local-First AI Provider Manager (Zero Paid API Keys Required)
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Prioritizes local Ollama models and falls back deterministically to open-source tool runners when offline.
              </p>
            </div>
            <button
              type="button"
              onClick={refreshProvider}
              disabled={probingProvider}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${probingProvider ? 'animate-spin' : ''}`} />
              Refresh Provider
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3.5">
              <div className="text-slate-400">Ollama CLI Installed</div>
              <div className={`font-mono font-semibold mt-1 ${providerStatus?.ollamaInstalled ? 'text-emerald-400' : 'text-amber-300'}`}>
                {providerStatus?.ollamaInstalled ? 'Yes (Detected)' : 'Not Detected on Host'}
              </div>
            </div>
            <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3.5">
              <div className="text-slate-400">Ollama Daemon Status</div>
              <div className={`font-mono font-semibold mt-1 ${providerStatus?.ollamaRunning ? 'text-emerald-400' : 'text-amber-300'}`}>
                {providerStatus?.ollamaRunning ? `Running (${providerStatus.models.length} models)` : 'Offline / Not Listening'}
              </div>
            </div>
            <div className="bg-[#060A12] border border-slate-800 rounded-lg p-3.5">
              <div className="text-slate-400">Desktop Companion Status</div>
              <div className={`font-mono font-semibold mt-1 ${companionStatus?.connected ? 'text-emerald-400' : 'text-amber-300'}`}>
                {companionStatus?.connected ? `Paired (${companionStatus.endpoint})` : 'Not Connected (Workstation Local)'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5">
              <label className="block text-xs text-slate-400 mb-1">Local Ollama Endpoint</label>
              <input
                value={ollamaEndpoint}
                onChange={(e) => onUpdateOllamaConfig({ ollamaEndpoint: e.target.value })}
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
              />
            </div>
            <div className="md:col-span-4">
              <label className="block text-xs text-slate-400 mb-1">Preferred Local Model</label>
              {providerStatus && providerStatus.models.length > 0 ? (
                <select
                  value={ollamaModel}
                  onChange={(e) => onUpdateOllamaConfig({ ollamaModel: e.target.value })}
                  className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                >
                  {providerStatus.models.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name} ({m.parameterSize || 'GGUF'})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={ollamaModel}
                  onChange={(e) => onUpdateOllamaConfig({ ollamaModel: e.target.value })}
                  className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                />
              )}
            </div>
            <label className="md:col-span-3 flex items-center gap-2 bg-[#060A12] border border-slate-800 rounded-lg px-3 py-2.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={useOllama}
                onChange={(e) => onUpdateOllamaConfig({ useOllama: e.target.checked })}
                className="accent-cyan-500"
              />
              Prefer Ollama When Online
            </label>
          </div>

          {providerStatus && (
            <div className="bg-[#060A12] border border-slate-800 rounded-lg p-4 space-y-2 text-xs">
              <div className="text-amber-300 font-medium">{providerStatus.hardwareNote}</div>
              <div className="text-slate-400 font-semibold pt-1">Local Setup Instructions:</div>
              <ul className="space-y-1 font-mono text-slate-300">
                {providerStatus.installInstructions.map((line) => (
                  <li key={line}>$ {line}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Browser Automation vs Desktop Companion Clarification */}
          <div className="bg-[#060A12] border border-slate-800 rounded-lg p-4 space-y-2 text-xs">
            <div className="font-semibold text-white flex items-center gap-2">
              <Monitor className="w-4 h-4 text-cyan-400" />
              Playwright Browser Automation vs. Senorita Desktop Companion
            </div>
            <p className="text-slate-300 leading-relaxed">
              Headless Playwright Chromium runs web research, DOM extraction, and screenshots inside isolated browser contexts. Real OS desktop automation (native mouse clicks, keyboard typing, window focus, screen capture, and desktop app launching) requires launching <span className="font-mono text-cyan-300">companion/senorita-companion.mjs</span> with <span className="font-mono text-cyan-300">SENORITA_COMPANION_TOKEN</span> and explicit user approval per action.
            </p>
          </div>

          <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={async () => {
                const res = await executeComputerTool({ action: 'inspect_env' });
                setComputerInfo(res.message || 'Inspected');
                setCompanionStatus({
                  connected: res.environment.companionConnected,
                  endpoint: res.environment.companionEndpoint,
                });
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-cyan-300 inline-flex items-center gap-1.5"
            >
              <Terminal className="w-3.5 h-3.5" />
              Inspect Host Computer &amp; Companion Capabilities
            </button>
            {computerInfo && <span className="text-xs text-slate-300">{computerInfo}</span>}
          </div>
        </div>
      )}

      {subTab === 'files' && (
        <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <FolderKanban className="w-4 h-4 text-cyan-400" />
                User-Isolated Workspace ({currentFolder || '/'})
              </h3>
              <p className="text-xs text-slate-400">
                Per-user path-confined workspace with categorized organization, ZIP extraction, and server-verified Level 4 delete protection
              </p>
            </div>
            <div className="flex items-center gap-2">
              {currentFolder && (
                <button
                  type="button"
                  onClick={() => setCurrentFolder('')}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-200"
                >
                  Root Folder
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  await executeFileTool({ action: 'organize', path: currentFolder });
                  refreshMemoryAndFiles();
                }}
                className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 text-xs font-medium"
              >
                Organize Folder by Type
              </button>
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newFolderName.trim()) return;
              const target = currentFolder ? `${currentFolder}/${newFolderName.trim()}` : newFolderName.trim();
              await executeFileTool({ action: 'create_folder', path: target });
              setNewFolderName('');
              refreshMemoryAndFiles();
            }}
            className="flex gap-2"
          >
            <input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="New folder name..."
              className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
            <button
              type="submit"
              className="px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Create Folder
            </button>
          </form>

          <div className="divide-y divide-slate-800/80">
            {workspaceEntries.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                Folder is empty. Run a file task or create a folder above.
              </div>
            ) : (
              workspaceEntries.map((entry) => (
                <div key={entry.relativePath} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      if (entry.type === 'directory') setCurrentFolder(entry.relativePath);
                    }}
                    className={`text-left font-mono truncate ${
                      entry.type === 'directory' ? 'text-cyan-300 hover:underline' : 'text-slate-200'
                    }`}
                  >
                    {entry.type === 'directory' ? `📁 ${entry.name}/` : `📄 ${entry.name}`}
                  </button>
                  <div className="flex items-center gap-3 shrink-0 text-slate-400 font-mono tabular-nums">
                    {entry.type === 'file' && <span>{entry.sizeBytes} B</span>}
                    {entry.type === 'file' && (
                      <button
                        type="button"
                        onClick={() => {
                          void downloadAuthenticatedUrl(
                            `/api/workspace/download?area=files&path=${encodeURIComponent(entry.relativePath)}`,
                            entry.name
                          );
                        }}
                        className="text-cyan-300 hover:text-cyan-200"
                      >
                        Download
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onRunAgentPrompt(`Delete file "${entry.relativePath}"`)
                      }
                      className="text-rose-400 hover:text-rose-300"
                      title="Delete (requires Level 4 approval)"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {subTab === 'memory' && memoryState && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Memory & Privacy Settings */}
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-cyan-400" />
                  SQLite Memory &amp; Privacy Controls
                </h3>
                <button
                  type="button"
                  onClick={async () => {
                    const blob = await memoryManager.exportMemoryJson();
                    const objUrl = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = objUrl;
                    a.download = 'senorita-memory-export.json';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
                  }}
                  className="px-2.5 py-1 rounded bg-slate-800 text-xs text-cyan-300 inline-flex items-center gap-1"
                >
                  <Download className="w-3 h-3" />
                  Export JSON
                </button>
              </div>

              <label className="flex items-center justify-between text-xs text-slate-300 py-1.5 border-b border-slate-800">
                <span>Persistent Memory Consent (never stores passwords/secrets)</span>
                <input
                  type="checkbox"
                  checked={memoryState.privacy.memoryConsentEnabled}
                  onChange={async (e) => {
                    await memoryManager.updatePrivacy({
                      ...memoryState.privacy,
                      memoryConsentEnabled: e.target.checked,
                    });
                    refreshMemoryAndFiles();
                  }}
                  className="accent-cyan-500"
                />
              </label>

              <label className="flex items-center justify-between text-xs text-slate-300 py-1.5 border-b border-slate-800">
                <span>Store Task Execution History</span>
                <input
                  type="checkbox"
                  checked={memoryState.privacy.storeTaskHistory}
                  onChange={async (e) => {
                    await memoryManager.updatePrivacy({
                      ...memoryState.privacy,
                      storeTaskHistory: e.target.checked,
                    });
                    refreshMemoryAndFiles();
                  }}
                  className="accent-cyan-500"
                />
              </label>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    await memoryManager.clearHistory('tasks');
                    refreshMemoryAndFiles();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 text-xs text-slate-300 hover:text-white"
                >
                  Clear Task History
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await memoryManager.clearHistory('memories');
                    refreshMemoryAndFiles();
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300"
                >
                  Clear Stored Memories
                </button>
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pt-2">
                {memoryState.memories.map((m) => (
                  <div key={m.id} className="p-2.5 rounded-lg bg-[#060A12] border border-slate-800 flex justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-medium text-cyan-300 truncate">{m.title}</div>
                      <div className="text-slate-400 truncate">{m.content}</div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await memoryManager.deleteMemory(m.id);
                        refreshMemoryAndFiles();
                      }}
                      className="text-slate-500 hover:text-rose-400 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Security Audit Log */}
            <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <Shield className="w-4 h-4 text-emerald-400" />
                Permission &amp; Security Audit Log
              </h3>
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {memoryState.auditLogs.length === 0 ? (
                  <div className="text-xs text-slate-500 py-4">No tool executions audited yet.</div>
                ) : (
                  memoryState.auditLogs.map((aud) => (
                    <div key={aud.id} className="p-2.5 rounded-lg bg-[#060A12] border border-slate-800 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2 font-mono">
                        <span className="text-cyan-300">{aud.toolName}</span>
                        <span className="text-amber-300">
                          L{aud.permissionLevel} · {aud.decision}
                        </span>
                      </div>
                      <div className="text-slate-400">{aud.summary}</div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
