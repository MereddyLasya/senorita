import { CalendarEvent, SuggestedTask } from '../types/jarvis';

export function exportEventsToIcs(events: CalendarEvent[]): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Senorita Spatial OS//Local Encrypted Calendar//EN',
    'CALSCALE:GREGORIAN',
  ];

  for (const evt of events) {
    const cleanDate = evt.date.replace(/-/g, '');
    const start = evt.startTime.replace(':', '') + '00';
    const end = evt.endTime.replace(':', '') + '00';
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${evt.id}@senorita.local`);
    lines.push(`DTSTART:${cleanDate}T${start}`);
    lines.push(`DTEND:${cleanDate}T${end}`);
    lines.push(`SUMMARY:${evt.title.replace(/\n/g, ' ')}`);
    if (evt.location) lines.push(`LOCATION:${evt.location.replace(/\n/g, ' ')}`);
    if (evt.notes) lines.push(`DESCRIPTION:${evt.notes.replace(/\n/g, '\\n')}`);
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function parseIcsToEvents(icsContent: string): CalendarEvent[] {
  const blocks = icsContent.split('BEGIN:VEVENT').slice(1);
  const imported: CalendarEvent[] = [];

  for (const block of blocks) {
    const endIdx = block.indexOf('END:VEVENT');
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;
    const getField = (name: string): string => {
      const regex = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'mi');
      const match = body.match(regex);
      return match ? match[1].trim() : '';
    };

    const summary = getField('SUMMARY') || 'Imported Calendar Event';
    const dtStart = getField('DTSTART');
    const dtEnd = getField('DTEND');
    const location = getField('LOCATION') || 'Local';
    const description = getField('DESCRIPTION').replace(/\\n/g, '\n');

    const parsedStart = parseIcsTimestamp(dtStart);
    const parsedEnd = parseIcsTimestamp(dtEnd);

    imported.push({
      id: `evt-ics-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: summary,
      date: parsedStart.date,
      startTime: parsedStart.time,
      endTime: parsedEnd.time || addOneHour(parsedStart.time),
      location,
      attendees: [],
      notes: description,
      category: 'meeting',
    });
  }

  return imported;
}

function parseIcsTimestamp(raw: string): { date: string; time: string } {
  const clean = raw.replace(/[^0-9T]/g, '');
  if (clean.length >= 8) {
    const date = `${clean.slice(0, 4)}-${clean.slice(4, 6)}-${clean.slice(6, 8)}`;
    let time = '09:00';
    const tIdx = clean.indexOf('T');
    if (tIdx >= 0 && clean.length >= tIdx + 5) {
      time = `${clean.slice(tIdx + 1, tIdx + 3)}:${clean.slice(tIdx + 3, tIdx + 5)}`;
    }
    return { date, time };
  }
  const now = new Date();
  return {
    date: now.toISOString().slice(0, 10),
    time: '09:00',
  };
}

function addOneHour(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const nextH = ((h || 9) + 1) % 24;
  return `${String(nextH).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;
}

export function synthesizeSuggestedTasks(
  events: CalendarEvent[],
  existingTasks: SuggestedTask[]
): SuggestedTask[] {
  const existingLinks = new Set(existingTasks.map((t) => t.linkedEventId).filter(Boolean));
  const suggestions: SuggestedTask[] = [];

  for (const evt of events) {
    if (existingLinks.has(evt.id)) continue;

    const [h, m] = evt.startTime.split(':').map(Number);
    const prepHour = Math.max(7, (h || 9) - 1);
    const dueTime = `${String(prepHour).padStart(2, '0')}:${String(m || 0).padStart(2, '0')}`;

    if (evt.category === 'meeting' || evt.attendees.length > 0) {
      const who = evt.attendees.length > 0 ? evt.attendees.join(' & ') : 'attendees';
      suggestions.push({
        id: `task-sug-${evt.id}`,
        title: `Draft agenda & briefing notes for "${evt.title}"`,
        reason: `Auto-generated from ${evt.date} ${evt.startTime} meeting with ${who}`,
        priority: 'high',
        dueTime,
        completed: false,
        linkedEventId: evt.id,
      });
    } else if (evt.category === 'deadline') {
      suggestions.push({
        id: `task-sug-${evt.id}`,
        title: `Run final verification checklist for "${evt.title}"`,
        reason: `Pre-deadline preparation for ${evt.date} at ${evt.startTime}`,
        priority: 'high',
        dueTime,
        completed: false,
        linkedEventId: evt.id,
      });
    } else {
      suggestions.push({
        id: `task-sug-${evt.id}`,
        title: `Silence notifications & prep workspace for "${evt.title}"`,
        reason: `Focus block protection before ${evt.startTime}`,
        priority: 'medium',
        dueTime,
        completed: false,
        linkedEventId: evt.id,
      });
    }
  }

  return suggestions;
}
