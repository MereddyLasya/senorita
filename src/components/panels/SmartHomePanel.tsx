import { useState } from 'react';
import { Lightbulb, Lock, Unlock, Thermometer, Volume2, Blinds } from 'lucide-react';
import { HomeDevice } from '../../types/jarvis';

interface SmartHomePanelProps {
  devices: HomeDevice[];
  onUpdateDevice: (id: string, patch: Partial<HomeDevice>) => void;
  onApplyScene: (scene: 'focus' | 'evening' | 'lockdown' | 'all_off') => void;
}

export function SmartHomePanel({ devices, onUpdateDevice, onApplyScene }: SmartHomePanelProps) {
  const [roomFilter, setRoomFilter] = useState<string>('All');
  const rooms = ['All', ...Array.from(new Set(devices.map((d) => d.room)))];

  const visibleDevices =
    roomFilter === 'All' ? devices : devices.filter((d) => d.room === roomFilter);

  const renderIcon = (cat: HomeDevice['category'], locked?: boolean) => {
    switch (cat) {
      case 'lighting':
        return <Lightbulb className="w-4 h-4 text-amber-400" />;
      case 'climate':
        return <Thermometer className="w-4 h-4 text-cyan-400" />;
      case 'security':
        return locked ? <Lock className="w-4 h-4 text-emerald-400" /> : <Unlock className="w-4 h-4 text-amber-400" />;
      case 'media':
        return <Volume2 className="w-4 h-4 text-cyan-400" />;
      case 'shades':
        return <Blinds className="w-4 h-4 text-slate-300" />;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Smart Home Spatial Control</h2>
          <p className="text-sm text-slate-400">
            Voice, gesture, and direct local hardware control · {devices.filter((d) => d.isOn).length} of {devices.length} active
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onApplyScene('focus')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            Focus Lighting
          </button>
          <button
            onClick={() => onApplyScene('evening')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:border-amber-500/50 transition-colors whitespace-nowrap shrink-0"
          >
            Evening Dim
          </button>
          <button
            onClick={() => onApplyScene('lockdown')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-600/20 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-600/30 transition-colors whitespace-nowrap shrink-0"
          >
            Lock Perimeter
          </button>
          <button
            onClick={() => onApplyScene('all_off')}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Lights Off
          </button>
        </div>
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#0B1220] border border-slate-800 rounded-lg w-fit max-w-full overflow-x-auto">
        {rooms.map((room) => (
          <button
            key={room}
            onClick={() => setRoomFilter(room)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              roomFilter === room
                ? 'bg-cyan-500/20 text-cyan-200'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {room}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleDevices.map((dev) => (
          <div
            key={dev.id}
            className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  {renderIcon(dev.category, dev.locked)}
                  <h3 className="text-sm font-semibold text-white truncate">{dev.name}</h3>
                </div>
                <div className="text-xs text-slate-400">
                  {dev.room} · {dev.category.charAt(0).toUpperCase() + dev.category.slice(1)}
                </div>
              </div>

              {dev.category === 'security' ? (
                <button
                  onClick={() =>
                    onUpdateDevice(dev.id, { locked: !dev.locked, isOn: !dev.locked })
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    dev.locked
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {dev.locked ? 'Locked' : 'Unlocked'}
                </button>
              ) : (
                <button
                  onClick={() => onUpdateDevice(dev.id, { isOn: !dev.isOn })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    dev.isOn
                      ? 'bg-cyan-500 text-slate-950 font-semibold'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  {dev.isOn ? 'Active' : 'Off'}
                </button>
              )}
            </div>

            {typeof dev.level === 'number' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-400">
                    {dev.category === 'climate'
                      ? 'Target Temperature'
                      : dev.category === 'lighting'
                        ? 'Brightness'
                        : dev.category === 'shades'
                          ? 'Open Position'
                          : 'Volume'}
                  </span>
                  <span className="font-mono tabular-nums text-cyan-300 font-medium">
                    {dev.level}
                    {dev.unit}
                  </span>
                </div>
                <input
                  type="range"
                  min={dev.category === 'climate' ? 60 : 0}
                  max={dev.category === 'climate' ? 82 : 100}
                  value={dev.level}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    onUpdateDevice(dev.id, {
                      level: val,
                      isOn: dev.category === 'climate' ? true : val > 0,
                    });
                  }}
                  aria-label={`${dev.name} level`}
                  className="w-full accent-cyan-500 cursor-pointer"
                />
              </div>
            )}

            {dev.category === 'lighting' && (
              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                <span className="text-xs text-slate-400">Color Tone</span>
                <div className="flex items-center gap-1">
                  {(['warm', 'neutral', 'cool'] as const).map((tone) => (
                    <button
                      key={tone}
                      onClick={() => onUpdateDevice(dev.id, { colorTemp: tone })}
                      className={`px-2.5 py-1 rounded text-xs capitalize transition-colors ${
                        dev.colorTemp === tone
                          ? 'bg-slate-800 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tone}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
