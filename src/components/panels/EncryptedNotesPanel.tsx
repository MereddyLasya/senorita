import React, { useState } from 'react';
import { Code2, Mail, Pin, Plus, Search, Trash2 } from 'lucide-react';
import { EncryptedNote } from '../../types/jarvis';

interface EncryptedNotesPanelProps {
  notes: EncryptedNote[];
  onAddNote: (note: Omit<EncryptedNote, 'id' | 'updatedAt'>) => void;
  onTogglePin: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onSendNoteToStudio: (note: EncryptedNote) => void;
  onSendNoteToEmail: (note: EncryptedNote) => void;
}

export function EncryptedNotesPanel({
  notes,
  onAddNote,
  onTogglePin,
  onDeleteNote,
  onSendNoteToStudio,
  onSendNoteToEmail,
}: EncryptedNotesPanelProps) {
  const [query, setQuery] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('General');
  const [content, setContent] = useState('');

  const filtered = [...notes]
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt))
    .filter(
      (n) =>
        n.title.toLowerCase().includes(query.toLowerCase()) ||
        n.content.toLowerCase().includes(query.toLowerCase()) ||
        n.category.toLowerCase().includes(query.toLowerCase())
    );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() && !content.trim()) return;
    onAddNote({
      title: title.trim() || content.trim().slice(0, 36),
      content: content.trim(),
      category: category.trim() || 'General',
      pinned: false,
    });
    setTitle('');
    setContent('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Encrypted Notes & Voice Memos</h2>
          <p className="text-sm text-slate-400">
            Zero-cloud private scratchpad · Say &ldquo;Take a note: ...&rdquo; or bridge notes into apps & emails
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search encrypted notes..."
            className="w-full bg-[#0B1220] border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-sm text-white"
          />
        </div>
      </div>

      <form
        onSubmit={handleCreate}
        className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Note title..."
            className="sm:col-span-2 bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          />
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category (e.g. Engineering)"
            className="bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          />
        </div>
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write private specs, reminders, or app ideas..."
          className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          required
        />
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            Encrypt & Save Note
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((note) => (
          <div
            key={note.id}
            className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-white truncate">{note.title}</h3>
                  <div className="text-xs text-slate-400 font-mono tabular-nums mt-0.5">
                    {note.category} · {new Date(note.updatedAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => onTogglePin(note.id)}
                    aria-label={`Pin ${note.title}`}
                    className={`p-1.5 rounded ${
                      note.pinned ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <Pin className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDeleteNote(note.id)}
                    aria-label={`Delete ${note.title}`}
                    className="p-1.5 text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-line">
                {note.content}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-2">
              <button
                onClick={() => onSendNoteToStudio(note)}
                className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-500/50 text-xs inline-flex items-center gap-1.5"
              >
                <Code2 className="w-3.5 h-3.5 text-cyan-400" />
                Build App From Note
              </button>
              <button
                onClick={() => onSendNoteToEmail(note)}
                className="px-2.5 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:border-cyan-500/50 text-xs inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5 text-amber-400" />
                Draft Email
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
