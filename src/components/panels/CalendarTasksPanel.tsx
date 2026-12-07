import React, { useRef, useState } from 'react';
import { Calendar as CalendarIcon, CheckCircle2, Circle, Download, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { CalendarEvent, SuggestedTask } from '../../types/jarvis';
import { exportEventsToIcs, parseIcsToEvents } from '../../lib/calendarSync';

interface CalendarTasksPanelProps {
  events: CalendarEvent[];
  tasks: SuggestedTask[];
  onAddEvent: (event: Omit<CalendarEvent, 'id'>) => void;
  onImportEvents: (events: CalendarEvent[]) => void;
  onDeleteEvent: (id: string) => void;
  onToggleTask: (id: string) => void;
  onAddTask: (task: Omit<SuggestedTask, 'id'>) => void;
  onSynthesizeTasks: () => number;
}

export function CalendarTasksPanel({
  events,
  tasks,
  onAddEvent,
  onImportEvents,
  onDeleteEvent,
  onToggleTask,
  onAddTask,
  onSynthesizeTasks,
}: CalendarTasksPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showEventForm, setShowEventForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newStart, setNewStart] = useState('14:00');
  const [newEnd, setNewEnd] = useState('15:00');
  const [newLocation, setNewLocation] = useState('Private Workspace');
  const [newAttendees, setNewAttendees] = useState('');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const sortedEvents = [...events].sort((a, b) =>
    `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
  );

  const handleExportIcs = () => {
    const content = exportEventsToIcs(events);
    const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'senorita-local-calendar.ics';
    a.click();
    URL.revokeObjectURL(url);
    setSyncNotice('Exported local calendar to .ics file.');
  };

  const handleImportIcs = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const parsed = parseIcsToEvents(text);
    if (parsed.length > 0) {
      onImportEvents(parsed);
      setSyncNotice(`Synced ${parsed.length} event(s) from ${file.name} into encrypted local storage.`);
    } else {
      setSyncNotice('No VEVENT records found in the selected .ics file.');
    }
    e.target.value = '';
  };

  const submitEvent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    onAddEvent({
      title: newTitle.trim(),
      date: newDate,
      startTime: newStart,
      endTime: newEnd,
      location: newLocation.trim() || 'Local',
      attendees: newAttendees
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      notes: '',
      category: 'meeting',
    });
    setNewTitle('');
    setNewAttendees('');
    setShowEventForm(false);
  };

  const submitTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    onAddTask({
      title: newTaskTitle.trim(),
      reason: 'Added manually to local encrypted task queue',
      priority: 'medium',
      dueTime: '17:00',
      completed: false,
    });
    setNewTaskTitle('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Local Calendar & Task Synthesis</h2>
          <p className="text-sm text-slate-400">
            Zero-cloud iCalendar (.ics) sync · {events.length} scheduled events · {tasks.filter((t) => !t.completed).length} pending tasks
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".ics,text/calendar"
            onChange={handleImportIcs}
            className="hidden"
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B1220] border border-slate-700 text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Sync .ics File
          </button>
          <button
            onClick={handleExportIcs}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0B1220] border border-slate-700 text-slate-200 hover:border-cyan-500/50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export .ics
          </button>
          <button
            onClick={() => setShowEventForm((v) => !v)}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-cyan-500 text-slate-950 font-semibold hover:bg-cyan-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Event
          </button>
        </div>
      </div>

      {syncNotice && (
        <div className="px-4 py-2.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-200">
          {syncNotice}
        </div>
      )}

      {showEventForm && (
        <form
          onSubmit={submitEvent}
          className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div className="sm:col-span-2 lg:col-span-1">
            <label className="block text-xs text-slate-400 mb-1">Event Title</label>
            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Design review with Pepper"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Date</label>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono tabular-nums"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Start</label>
              <input
                type="time"
                value={newStart}
                onChange={(e) => setNewStart(e.target.value)}
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-2.5 py-2 text-sm text-white font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">End</label>
              <input
                type="time"
                value={newEnd}
                onChange={(e) => setNewEnd(e.target.value)}
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-2.5 py-2 text-sm text-white font-mono tabular-nums"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Location</label>
            <input
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Attendees (comma separated)</label>
            <input
              value={newAttendees}
              onChange={(e) => setNewAttendees(e.target.value)}
              placeholder="Pepper Potts, Bruce Banner"
              className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
            />
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400"
            >
              Save Event
            </button>
            <button
              type="button"
              onClick={() => setShowEventForm(false)}
              className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm hover:bg-slate-700"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Calendar Timeline */}
        <div className="lg:col-span-7 bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <CalendarIcon className="w-4 h-4 text-cyan-400" />
              Scheduled Agenda
            </h3>
            <span className="text-xs text-slate-400 font-mono tabular-nums">
              {sortedEvents.length} entries
            </span>
          </div>

          {sortedEvents.length === 0 ? (
            <p className="text-sm text-slate-400 py-6 text-center">
              No events scheduled. Add an event or sync a local .ics calendar file.
            </p>
          ) : (
            <div className="divide-y divide-slate-800/80">
              {sortedEvents.map((evt) => (
                <div key={evt.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs text-cyan-300 font-mono tabular-nums">
                      {evt.date} · {evt.startTime}–{evt.endTime} · {evt.location}
                    </div>
                    <div className="text-sm font-medium text-white truncate">{evt.title}</div>
                    {evt.attendees.length > 0 && (
                      <div className="text-xs text-slate-400">
                        With {evt.attendees.join(', ')}
                      </div>
                    )}
                    {evt.notes && <p className="text-xs text-slate-500">{evt.notes}</p>}
                  </div>
                  <button
                    onClick={() => onDeleteEvent(evt.id)}
                    aria-label={`Remove ${evt.title}`}
                    className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* AI Suggested Tasks */}
        <div className="lg:col-span-5 bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Suggested Action Tasks</h3>
            <button
              onClick={() => {
                const count = onSynthesizeTasks();
                setSyncNotice(
                  count > 0
                    ? `Synthesized ${count} new task(s) from your upcoming calendar events.`
                    : 'All calendar events already have preparation tasks queued.'
                );
              }}
              className="px-2.5 py-1 rounded-md text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 hover:bg-amber-500/25 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Suggest Tasks
            </button>
          </div>

          <form onSubmit={submitTask} className="flex gap-2">
            <input
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add custom task..."
              className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-white"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700 shrink-0"
            >
              Add
            </button>
          </form>

          <div className="divide-y divide-slate-800/80">
            {tasks.map((task) => (
              <div key={task.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                <button
                  onClick={() => onToggleTask(task.id)}
                  className="mt-0.5 text-cyan-400 hover:text-cyan-300 shrink-0"
                  aria-label={`Toggle ${task.title}`}
                >
                  {task.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                <div className="space-y-0.5 min-w-0">
                  <div
                    className={`text-sm font-medium ${
                      task.completed ? 'line-through text-slate-500' : 'text-slate-100'
                    }`}
                  >
                    {task.title}
                  </div>
                  <div className="text-xs text-slate-400">
                    Due {task.dueTime} · {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
                  </div>
                  <div className="text-xs text-slate-500">{task.reason}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
