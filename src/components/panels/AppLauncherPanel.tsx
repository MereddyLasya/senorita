import React, { useState } from 'react';
import { ExternalLink, Mic, Plus, Search, Terminal } from 'lucide-react';
import { InstalledApp } from '../../types/jarvis';

interface AppLauncherPanelProps {
  apps: InstalledApp[];
  onLaunchApp: (app: InstalledApp) => void;
  onAddApp: (app: Omit<InstalledApp, 'id' | 'launchCount'>) => void;
}

export function AppLauncherPanel({ apps, onLaunchApp, onAddApp }: AppLauncherPanelProps) {
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<InstalledApp['category']>('Productivity');
  const [triggers, setTriggers] = useState('');
  const [protocolUrl, setProtocolUrl] = useState('');
  const [description, setDescription] = useState('');

  const filtered = apps.filter(
    (app) =>
      app.name.toLowerCase().includes(query.toLowerCase()) ||
      app.triggers.some((t) => t.toLowerCase().includes(query.toLowerCase())) ||
      app.category.toLowerCase().includes(query.toLowerCase())
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !protocolUrl.trim()) return;
    onAddApp({
      name: name.trim(),
      category,
      triggers: triggers
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean),
      protocolUrl: protocolUrl.trim(),
      description: description.trim() || `Launch ${name.trim()}`,
    });
    setName('');
    setTriggers('');
    setProtocolUrl('');
    setDescription('');
    setShowAdd(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Installed Application Launcher</h2>
          <p className="text-sm text-slate-400">
            Voice-triggered protocol launchers · Say &ldquo;Open VS Code&rdquo; or &ldquo;Launch Spotify&rdquo;
          </p>
        </div>

        <button
          onClick={() => setShowAdd((v) => !v)}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Register Application
        </button>
      </div>

      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Application Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Figma"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as InstalledApp['category'])}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="Development">Development</option>
              <option value="Communication">Communication</option>
              <option value="Media">Media</option>
              <option value="Productivity">Productivity</option>
              <option value="Utilities">Utilities</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">URL Scheme or Local Trigger</label>
            <input
              value={protocolUrl}
              onChange={(e) => setProtocolUrl(e.target.value)}
              placeholder="figma:// or https://..."
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Voice Aliases (comma separated)</label>
            <input
              value={triggers}
              onChange={(e) => setTriggers(e.target.value)}
              placeholder="figma, design tool"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="md:col-span-2 flex items-center gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400"
            >
              Save Trigger
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter installed apps or voice triggers..."
          className="w-full bg-[#0B1220] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-slate-500"
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((app) => (
          <div
            key={app.id}
            className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-cyan-400" />
                  {app.name}
                </h3>
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  {app.launchCount} runs
                </span>
              </div>
              <div className="text-xs text-slate-400">{app.category}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{app.description}</p>
            </div>

            <div className="space-y-3 pt-3 border-t border-slate-800/80">
              <div className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
                <Mic className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">Triggers: {app.triggers.join(', ')}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono text-slate-500 truncate">{app.protocolUrl}</span>
                <a
                  href={app.protocolUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => onLaunchApp(app)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/25 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  Launch
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
