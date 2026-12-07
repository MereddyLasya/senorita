import React, { useState } from 'react';
import { Play, Plus, Trash2, Zap } from 'lucide-react';
import { AutomationRoutine, HologramMode, InstalledApp, RoutineStep } from '../../types/jarvis';

interface RoutinesPanelProps {
  routines: AutomationRoutine[];
  apps: InstalledApp[];
  onRunRoutine: (routine: AutomationRoutine) => void;
  onAddRoutine: (routine: Omit<AutomationRoutine, 'id' | 'runCount'>) => void;
  onDeleteRoutine: (id: string) => void;
}

export function RoutinesPanel({
  routines,
  apps,
  onRunRoutine,
  onAddRoutine,
  onDeleteRoutine,
}: RoutinesPanelProps) {
  const [showBuilder, setShowBuilder] = useState(false);
  const [name, setName] = useState('');
  const [triggerPhrase, setTriggerPhrase] = useState('');
  const [description, setDescription] = useState('');
  const [scene, setScene] = useState<'focus' | 'evening' | 'lockdown' | 'all_off' | 'none'>('focus');
  const [holoMode, setHoloMode] = useState<HologramMode | 'none'>('blueprint_cad');
  const [appName, setAppName] = useState<string>('');
  const [speakText, setSpeakText] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !triggerPhrase.trim()) return;

    const steps: RoutineStep[] = [];
    if (scene !== 'none') {
      steps.push({
        id: `rs-${Date.now()}-1`,
        actionType: 'home_scene',
        label: `Apply "${scene.replace('_', ' ')}" Home Scene`,
        payload: { scene },
      });
    }
    if (holoMode !== 'none') {
      steps.push({
        id: `rs-${Date.now()}-2`,
        actionType: 'hologram_mode',
        label: `Set Hologram to ${holoMode.replace('_', ' ')}`,
        payload: { mode: holoMode },
      });
    }
    if (appName) {
      steps.push({
        id: `rs-${Date.now()}-3`,
        actionType: 'launch_app',
        label: `Launch ${appName}`,
        payload: { appName },
      });
    }
    if (speakText.trim()) {
      steps.push({
        id: `rs-${Date.now()}-4`,
        actionType: 'speak',
        label: `Voice confirmation`,
        payload: { text: speakText.trim() },
      });
    }

    if (steps.length === 0) {
      steps.push({
        id: `rs-${Date.now()}-fallback`,
        actionType: 'speak',
        label: 'Speak protocol confirmation',
        payload: { text: `${name.trim()} executed.` },
      });
    }

    onAddRoutine({
      name: name.trim(),
      triggerPhrase: triggerPhrase.trim().toLowerCase(),
      description: description.trim() || 'Custom multi-step autonomous protocol',
      steps,
    });

    setName('');
    setTriggerPhrase('');
    setDescription('');
    setSpeakText('');
    setShowBuilder(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Autonomous Routines & Protocols</h2>
          <p className="text-sm text-slate-400">
            Multi-step voice and one-tap macros executed locally across your home, hologram, and apps
          </p>
        </div>

        <button
          onClick={() => setShowBuilder((v) => !v)}
          className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Protocol
        </button>
      </div>

      {showBuilder && (
        <form
          onSubmit={handleCreate}
          className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Protocol Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Night Security Sweep"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Voice Trigger Phrase</label>
            <input
              value={triggerPhrase}
              onChange={(e) => setTriggerPhrase(e.target.value)}
              placeholder="night mode"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              required
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Description</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Locks doors, dims lights, and switches hologram mode."
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Smart Home Scene Step</label>
            <select
              value={scene}
              onChange={(e) => setScene(e.target.value as typeof scene)}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="none">No home scene change</option>
              <option value="focus">Focus Lighting</option>
              <option value="evening">Evening Dim</option>
              <option value="lockdown">Lock Perimeter</option>
              <option value="all_off">Lights & Audio Off</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Hologram Mode Step</label>
            <select
              value={holoMode}
              onChange={(e) => setHoloMode(e.target.value as typeof holoMode)}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="none">Keep current hologram</option>
              <option value="arc_core">Arc Reactor Core</option>
              <option value="neural_mesh">Neural Synapse Mesh</option>
              <option value="blueprint_cad">CAD Blueprint Assembly</option>
              <option value="tactical_globe">Tactical Telemetry Globe</option>
              <option value="audio_spectrum">Audio Spectrum Matrix</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Optional App Launch</label>
            <select
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            >
              <option value="">None</option>
              {apps.map((a) => (
                <option key={a.id} value={a.name}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Spoken Confirmation</label>
            <input
              value={speakText}
              onChange={(e) => setSpeakText(e.target.value)}
              placeholder="Night security sweep complete."
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="md:col-span-2 flex gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400"
            >
              Save Protocol
            </button>
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {routines.map((routine) => (
          <div
            key={routine.id}
            className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-base font-semibold text-white flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{routine.name}</span>
                </h3>
                <button
                  onClick={() => onDeleteRoutine(routine.id)}
                  aria-label={`Delete ${routine.name}`}
                  className="p-1 text-slate-500 hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <div className="text-xs text-cyan-300">
                Voice trigger: &ldquo;{routine.triggerPhrase}&rdquo; · {routine.runCount} runs
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{routine.description}</p>

              <ul className="pt-2 space-y-1.5 border-t border-slate-800/70">
                {routine.steps.map((step, idx) => (
                  <li key={step.id} className="text-xs text-slate-300 flex items-center gap-2">
                    <span className="font-mono tabular-nums text-slate-500">0{idx + 1}.</span>
                    <span className="truncate">{step.label}</span>
                  </li>
                ))}
              </ul>
            </div>

            <button
              onClick={() => onRunRoutine(routine)}
              className="w-full py-2 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/25 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              Run Protocol Now
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
