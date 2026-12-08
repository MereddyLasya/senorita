export type WorkspaceModule =
  | 'core'
  | 'agent'
  | 'home'
  | 'routines'
  | 'calendar'
  | 'apps'
  | 'studio'
  | 'notes'
  | 'comms'
  | 'vault';

export type HologramMode =
  | 'arc_core'
  | 'neural_mesh'
  | 'blueprint_cad'
  | 'tactical_globe'
  | 'audio_spectrum';

export type HologramPalette = 'cyan' | 'amber' | 'emerald';

export type InferenceMode = 'local_browser' | 'ollama_local' | 'hybrid_gemini';

export type GestureType =
  | 'none'
  | 'open_palm'
  | 'pinch'
  | 'fist'
  | 'swipe_left'
  | 'swipe_right'
  | 'point'
  | 'peace';

export type DeviceCategory = 'lighting' | 'climate' | 'security' | 'media' | 'shades';

export interface HomeDevice {
  id: string;
  name: string;
  room: string;
  category: DeviceCategory;
  isOn: boolean;
  level?: number; // brightness 0-100, temp 60-80, volume 0-100, open %
  unit?: string;
  colorTemp?: 'warm' | 'neutral' | 'cool';
  locked?: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  location: string;
  attendees: string[];
  notes: string;
  category: 'meeting' | 'focus' | 'personal' | 'deadline';
}

export interface SuggestedTask {
  id: string;
  title: string;
  reason: string;
  priority: 'high' | 'medium' | 'low';
  dueTime: string;
  completed: boolean;
  linkedEventId?: string;
}

export interface InstalledApp {
  id: string;
  name: string;
  category: 'Development' | 'Communication' | 'Media' | 'Productivity' | 'Utilities';
  triggers: string[];
  protocolUrl: string;
  description: string;
  launchCount: number;
  lastLaunched?: string;
}

export interface Contact {
  id: string;
  name: string;
  role: string;
  phone: string;
  whatsapp: string;
  email: string;
  favorite: boolean;
  notes: string;
}

export interface MessageRecord {
  id: string;
  contactId: string;
  contactName: string;
  channel: 'whatsapp' | 'sms' | 'internal';
  direction: 'outbound' | 'inbound';
  body: string;
  timestamp: string;
  status: 'sent' | 'queued' | 'delivered';
  autonomous?: boolean;
}

export interface CallRecord {
  id: string;
  contactId: string;
  contactName: string;
  phone: string;
  timestamp: string;
  durationSec: number;
  status: 'completed' | 'initiated' | 'missed';
}

export interface EmailDraft {
  id: string;
  to: string;
  toName: string;
  subject: string;
  body: string;
  status: 'draft' | 'sent' | 'scheduled';
  updatedAt: string;
  autonomous?: boolean;
}

export interface GeneratedSnippet {
  id: string;
  title: string;
  prompt: string;
  language: 'html' | 'tsx' | 'python';
  code: string;
  createdAt: string;
  engine: string;
}

export interface CommandEntry {
  id: string;
  role: 'user' | 'jarvis';
  text: string;
  timestamp: string;
  source: 'voice' | 'text' | 'gesture';
  actionSummary?: string;
  engineUsed?: string;
}

export interface RoutineStep {
  id: string;
  actionType: 'home_scene' | 'device_set' | 'launch_app' | 'whatsapp' | 'speak' | 'hologram_mode';
  label: string;
  payload: Record<string, string | number | boolean>;
}

export interface AutomationRoutine {
  id: string;
  name: string;
  triggerPhrase: string;
  description: string;
  steps: RoutineStep[];
  runCount: number;
  lastRun?: string;
}

export interface EncryptedNote {
  id: string;
  title: string;
  content: string;
  category: string;
  pinned: boolean;
  updatedAt: string;
}

export interface JarvisVaultData {
  devices: HomeDevice[];
  events: CalendarEvent[];
  tasks: SuggestedTask[];
  apps: InstalledApp[];
  contacts: Contact[];
  messages: MessageRecord[];
  calls: CallRecord[];
  emails: EmailDraft[];
  snippets: GeneratedSnippet[];
  commands: CommandEntry[];
  routines: AutomationRoutine[];
  notes: EncryptedNote[];
  settings: {
    inferenceMode: InferenceMode;
    ollamaEndpoint: string;
    ollamaModel: string;
    voiceEnabled: boolean;
    wakeWordEnabled: boolean;
    autonomousExecution: boolean;
    wakeWord: string;
    ownerName: string;
    hologramMode: HologramMode;
    hologramPalette: HologramPalette;
  };
}
