import React, { useState } from 'react';
import { Mail, MessageSquare, Phone, Plus, Send, Star, Trash2, UserPlus } from 'lucide-react';
import { CallRecord, Contact, EmailDraft, MessageRecord } from '../../types/jarvis';

interface CommsContactsPanelProps {
  contacts: Contact[];
  messages: MessageRecord[];
  calls: CallRecord[];
  emails: EmailDraft[];
  onAddContact: (c: Omit<Contact, 'id'>) => void;
  onDeleteContact: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onSendWhatsApp: (contact: Contact, body: string, autonomous?: boolean) => void;
  onPlaceCall: (contact: Contact) => void;
  onSaveEmail: (email: Omit<EmailDraft, 'id' | 'updatedAt'>) => void;
  onDispatchEmail: (id: string) => void;
}

export function CommsContactsPanel({
  contacts,
  messages,
  calls,
  emails,
  onAddContact,
  onDeleteContact,
  onToggleFavorite,
  onSendWhatsApp,
  onPlaceCall,
  onSaveEmail,
  onDispatchEmail,
}: CommsContactsPanelProps) {
  const [subTab, setSubTab] = useState<'whatsapp' | 'contacts' | 'email'>('whatsapp');
  const [selectedContactId, setSelectedContactId] = useState<string>(contacts[0]?.id || '');
  const [waText, setWaText] = useState('');
  const [contactSearch, setContactSearch] = useState('');

  // Add contact form
  const [showAddContact, setShowAddContact] = useState(false);
  const [cName, setCName] = useState('');
  const [cRole, setCRole] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');

  // Email composer
  const [eTo, setETo] = useState(contacts[0]?.email || '');
  const [eToName, setEToName] = useState(contacts[0]?.name || '');
  const [eSubject, setESubject] = useState('');
  const [eBody, setEBody] = useState('');

  const activeContact = contacts.find((c) => c.id === selectedContactId) || contacts[0];
  const filteredContacts = contacts.filter(
    (c) =>
      c.name.toLowerCase().includes(contactSearch.toLowerCase()) ||
      c.role.toLowerCase().includes(contactSearch.toLowerCase()) ||
      c.phone.includes(contactSearch)
  );

  const threadMessages = activeContact
    ? messages.filter((m) => m.contactId === activeContact.id)
    : [];

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeContact || !waText.trim()) return;
    onSendWhatsApp(activeContact, waText.trim(), false);
    setWaText('');
  };

  const handleCreateContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim() || !cPhone.trim()) return;
    const digits = cPhone.replace(/[^0-9]/g, '');
    onAddContact({
      name: cName.trim(),
      role: cRole.trim() || 'Private Contact',
      phone: cPhone.trim(),
      whatsapp: digits,
      email: cEmail.trim() || `${cName.trim().toLowerCase().replace(/\s+/g, '.')}@local`,
      favorite: false,
      notes: 'Stored in AES-256 local vault',
    });
    setCName('');
    setCRole('');
    setCPhone('');
    setCEmail('');
    setShowAddContact(false);
  };

  const handleCreateEmail = (e: React.FormEvent, sendNow: boolean) => {
    e.preventDefault();
    if (!eTo.trim() || !eSubject.trim()) return;
    onSaveEmail({
      to: eTo.trim(),
      toName: eToName.trim() || eTo.trim(),
      subject: eSubject.trim(),
      body: eBody.trim(),
      status: sendNow ? 'sent' : 'draft',
    });
    setESubject('');
    setEBody('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Communications, WhatsApp & Private Directory</h2>
          <p className="text-sm text-slate-400">
            Encrypted local contact database · {contacts.length} contacts · {messages.length} archived messages
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B1220] border border-slate-800 rounded-lg">
          <button
            onClick={() => setSubTab('whatsapp')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'whatsapp' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            WhatsApp & Calls
          </button>
          <button
            onClick={() => setSubTab('contacts')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'contacts' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" />
            Contacts DB
          </button>
          <button
            onClick={() => setSubTab('email')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              subTab === 'email' ? 'bg-cyan-500/20 text-cyan-200' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Mail className="w-3.5 h-3.5" />
            Email Admin
          </button>
        </div>
      </div>

      {subTab === 'whatsapp' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Contact Selector */}
          <div className="lg:col-span-4 bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Local Contacts</h3>
            <div className="divide-y divide-slate-800/80">
              {contacts.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelectedContactId(c.id)}
                  className={`w-full text-left py-2.5 px-2.5 rounded-lg flex items-center justify-between gap-2 transition-colors ${
                    activeContact?.id === c.id
                      ? 'bg-cyan-500/15 text-white'
                      : 'text-slate-300 hover:bg-slate-900/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{c.name}</div>
                    <div className="text-xs text-slate-400 truncate font-mono tabular-nums">{c.phone}</div>
                  </div>
                  {c.favorite && <Star className="w-3.5 h-3.5 text-amber-400 shrink-0" />}
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2">
              <h4 className="text-xs font-semibold text-slate-300">Recent Call Log</h4>
              {calls.slice(0, 4).map((call) => (
                <div key={call.id} className="text-xs text-slate-400 flex items-center justify-between">
                  <span className="truncate">{call.contactName}</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {call.status}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Active Thread & Direct Actions */}
          <div className="lg:col-span-8 bg-[#0B1220] border border-slate-800 rounded-xl flex flex-col overflow-hidden">
            {activeContact ? (
              <>
                <div className="px-5 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">{activeContact.name}</div>
                    <div className="text-xs text-slate-400">
                      {activeContact.role} · {activeContact.phone}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={`tel:${activeContact.phone}`}
                      onClick={() => onPlaceCall(activeContact)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/25 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      Call Now
                    </a>
                    <a
                      href={`https://wa.me/${activeContact.whatsapp}?text=${encodeURIComponent(waText || 'Hello from Senorita Spatial OS')}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 hover:bg-cyan-500/25 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      Open WhatsApp Relay
                    </a>
                  </div>
                </div>

                <div className="p-5 flex-1 space-y-3 min-h-[260px] max-h-[340px] overflow-y-auto bg-[#060A12]">
                  {threadMessages.length === 0 ? (
                    <p className="text-xs text-slate-500 text-center py-10">
                      No encrypted messages logged with {activeContact.name} yet.
                    </p>
                  ) : (
                    threadMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          msg.direction === 'outbound' ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`max-w-[80%] rounded-xl px-3.5 py-2.5 text-sm ${
                            msg.direction === 'outbound'
                              ? 'bg-cyan-600/25 border border-cyan-500/30 text-slate-100'
                              : 'bg-slate-900 border border-slate-800 text-slate-200'
                          }`}
                        >
                          {msg.body}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          {msg.autonomous ? ' · Autonomous Dispatch' : ''} · {msg.status}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleSendMessage} className="p-3.5 border-t border-slate-800 flex gap-2">
                  <input
                    value={waText}
                    onChange={(e) => setWaText(e.target.value)}
                    placeholder={`Message ${activeContact.name} via WhatsApp...`}
                    className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2 text-sm text-white"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 inline-flex items-center gap-1.5 shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send
                  </button>
                </form>
              </>
            ) : (
              <div className="p-8 text-center text-sm text-slate-400">
                Add a contact in the Contacts DB tab to start messaging.
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === 'contacts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <input
              value={contactSearch}
              onChange={(e) => setContactSearch(e.target.value)}
              placeholder="Search encrypted contacts..."
              className="w-full max-w-sm bg-[#0B1220] border border-slate-800 rounded-lg px-3.5 py-2 text-sm text-white"
            />
            <button
              onClick={() => setShowAddContact((v) => !v)}
              className="px-3.5 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Contact
            </button>
          </div>

          {showAddContact && (
            <form
              onSubmit={handleCreateContact}
              className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4"
            >
              <input
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                placeholder="Full Name"
                className="bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                required
              />
              <input
                value={cRole}
                onChange={(e) => setCRole(e.target.value)}
                placeholder="Role / Relationship"
                className="bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              />
              <input
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                placeholder="Phone (+14155550123)"
                className="bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white font-mono"
                required
              />
              <input
                value={cEmail}
                onChange={(e) => setCEmail(e.target.value)}
                placeholder="Email address"
                className="bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
              />
              <div className="md:col-span-2 flex gap-2">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold"
                >
                  Save to Encrypted DB
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddContact(false)}
                  className="px-4 py-2 rounded-lg bg-slate-800 text-slate-300 text-sm"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="bg-[#0B1220] border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="py-3 px-4 font-medium">Name</th>
                  <th className="py-3 px-4 font-medium">Phone / WhatsApp</th>
                  <th className="py-3 px-4 font-medium hidden md:table-cell">Email</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 text-sm">
                {filteredContacts.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-900/40">
                    <td className="py-3 px-4">
                      <div className="font-medium text-white">{c.name}</div>
                      <div className="text-xs text-slate-400">{c.role}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-300">
                      {c.phone}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-400 hidden md:table-cell">
                      {c.email}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          onClick={() => onToggleFavorite(c.id)}
                          aria-label={`Favorite ${c.name}`}
                          className="p-1.5 text-slate-400 hover:text-amber-400"
                        >
                          <Star className={`w-4 h-4 ${c.favorite ? 'text-amber-400 fill-amber-400' : ''}`} />
                        </button>
                        <a
                          href={`tel:${c.phone}`}
                          onClick={() => onPlaceCall(c)}
                          className="p-1.5 text-emerald-400 hover:text-emerald-300"
                          aria-label={`Call ${c.name}`}
                        >
                          <Phone className="w-4 h-4" />
                        </a>
                        <button
                          onClick={() => onDeleteContact(c.id)}
                          aria-label={`Delete ${c.name}`}
                          className="p-1.5 text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'email' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => handleCreateEmail(e, true)}
            className="lg:col-span-6 bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-white">Administrative Email Composer</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Recipient</label>
                <select
                  value={eTo}
                  onChange={(e) => {
                    const c = contacts.find((x) => x.email === e.target.value);
                    setETo(e.target.value);
                    if (c) setEToName(c.name);
                  }}
                  className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                >
                  {contacts.map((c) => (
                    <option key={c.id} value={c.email}>
                      {c.name} ({c.email})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Or Custom Email</label>
                <input
                  value={eTo}
                  onChange={(e) => setETo(e.target.value)}
                  className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Subject</label>
              <input
                value={eSubject}
                onChange={(e) => setESubject(e.target.value)}
                placeholder="Quarterly review & meeting schedule"
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                required
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Message Body</label>
              <textarea
                rows={5}
                value={eBody}
                onChange={(e) => setEBody(e.target.value)}
                placeholder="Write or dictate email body..."
                className="w-full bg-[#060A12] border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                required
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-cyan-500 text-slate-950 text-xs font-semibold hover:bg-cyan-400"
              >
                Dispatch & Archive
              </button>
              <button
                type="button"
                onClick={(e) => handleCreateEmail(e, false)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-slate-200 text-xs font-medium hover:bg-slate-700"
              >
                Save Draft
              </button>
              <a
                href={`mailto:${encodeURIComponent(eTo)}?subject=${encodeURIComponent(eSubject)}&body=${encodeURIComponent(eBody)}`}
                className="px-3 py-2 rounded-lg border border-slate-700 text-slate-300 hover:text-white text-xs"
              >
                Open Mail Client
              </a>
            </div>
          </form>

          <div className="lg:col-span-6 bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Drafts & Sent Archive</h3>
            <div className="divide-y divide-slate-800/80">
              {emails.map((mail) => (
                <div key={mail.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-white truncate">{mail.subject}</span>
                    <span
                      className={`text-xs font-medium shrink-0 ${
                        mail.status === 'sent' ? 'text-emerald-400' : 'text-amber-300'
                      }`}
                    >
                      {mail.status === 'sent' ? 'Sent' : 'Draft'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-400">
                    To: {mail.toName} ({mail.to})
                  </div>
                  <p className="text-xs text-slate-300 whitespace-pre-line line-clamp-3">
                    {mail.body}
                  </p>
                  {mail.status === 'draft' && (
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        onClick={() => onDispatchEmail(mail.id)}
                        className="px-2.5 py-1 rounded bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-xs font-medium hover:bg-cyan-500/25"
                      >
                        Send Autonomously
                      </button>
                      <a
                        href={`mailto:${encodeURIComponent(mail.to)}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`}
                        className="text-xs text-slate-400 hover:text-white"
                      >
                        Open in Mail App
                      </a>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
