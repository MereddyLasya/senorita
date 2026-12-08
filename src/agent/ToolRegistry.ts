import { PermissionLevel } from '../types/agent';
import { executeBrowserTool } from '../tools/BrowserTool';
import { convertWorkspaceDocument, executeDocumentTool } from '../tools/DocumentTool';
import { executeSpreadsheetTool } from '../tools/SpreadsheetTool';
import { executePresentationTool } from '../tools/PresentationTool';
import { executeAppBuilderTool } from '../tools/AppBuilderTool';
import { executeResearchTool } from '../tools/ResearchTool';
import { executeFileTool } from '../tools/FileTool';
import { executeComputerTool } from '../tools/ComputerTool';

export interface ToolDefinition {
  name: string;
  description: string;
  permissionLevel: PermissionLevel;
  permissionReason: string;
  execute: (args: Record<string, unknown>, context: ToolExecutionContext) => Promise<Record<string, unknown>>;
}

export interface ToolExecutionContext {
  taskId: string;
  ollamaEndpoint: string;
  ollamaModel: string;
  useOllama: boolean;
  approvedByUser: boolean;
  approvalId?: string;
  idempotencyKey?: string;
  onLegacyDirective?: (prompt: string) => Promise<{ reply: string; actionSummary?: string }>;
}

const registry = new Map<string, ToolDefinition>();

function register(def: ToolDefinition) {
  registry.set(def.name, def);
}

register({
  name: 'browser_youtube_search',
  description: 'Open YouTube in Playwright Chromium and search for videos.',
  permissionLevel: 1,
  permissionReason: 'Read-only public web search on YouTube',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'youtube_search',
      query: String(args.query || ''),
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'browser_navigate',
  description: 'Open a public HTTP/HTTPS URL in Playwright Chromium and inspect DOM.',
  permissionLevel: 1,
  permissionReason: 'Read-only public website navigation',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'navigate',
      url: String(args.url || ''),
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'browser_search',
  description: 'Search the web via DuckDuckGo inside Playwright Chromium.',
  permissionLevel: 1,
  permissionReason: 'Read-only web search',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'search',
      query: String(args.query || ''),
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'browser_click',
  description: 'Click an interactive element inside Playwright Chromium (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Interactive browser click action inside active web session',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'click',
      selector: String(args.selector || ''),
      approvalId: ctx.approvalId,
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'browser_fill',
  description: 'Fill a form input inside Playwright Chromium (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Interactive browser text input inside active web session',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'fill',
      selector: String(args.selector || ''),
      text: String(args.text || ''),
      approvalId: ctx.approvalId,
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'browser_download',
  description: 'Download a file from an authorized public URL into workspace/browser/downloads.',
  permissionLevel: 2,
  permissionReason: 'Reversible download into isolated browser workspace',
  execute: async (args, ctx) => {
    const res = await executeBrowserTool({
      taskId: ctx.taskId,
      action: 'download',
      url: String(args.url || ''),
      idempotencyKey: ctx.idempotencyKey,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'document_create',
  description: 'Generate a validated PDF, DOCX, Markdown, or TXT file with formatting and tables.',
  permissionLevel: 2,
  permissionReason: 'Create downloadable document in workspace/docs',
  execute: async (args, ctx) => {
    const format = (args.format === 'docx' || args.format === 'txt' || args.format === 'md' ? args.format : 'pdf') as
      | 'pdf'
      | 'docx'
      | 'txt'
      | 'md';
    const res = await executeDocumentTool({
      taskId: ctx.taskId,
      title: String(args.title || args.topic || 'Senorita Report'),
      topic: String(args.topic || args.title || 'General'),
      format,
      pageCount: typeof args.pageCount === 'number' ? args.pageCount : undefined,
      useOllama: ctx.useOllama,
      ollamaEndpoint: ctx.ollamaEndpoint,
      ollamaModel: ctx.ollamaModel,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'document_convert',
  description: 'Convert an existing workspace document into PDF or DOCX.',
  permissionLevel: 2,
  permissionReason: 'Reversible document format conversion in workspace/docs',
  execute: async (args, ctx) => {
    const res = await convertWorkspaceDocument({
      taskId: ctx.taskId,
      sourceArea: args.sourceArea === 'files' ? 'files' : 'docs',
      sourcePath: String(args.sourcePath || ''),
      targetFormat: args.targetFormat === 'docx' ? 'docx' : 'pdf',
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'spreadsheet_create',
  description: 'Create a real Excel XLSX workbook with formulas or CSV file.',
  permissionLevel: 2,
  permissionReason: 'Create downloadable spreadsheet in workspace/docs',
  execute: async (args, ctx) => {
    const res = await executeSpreadsheetTool({
      taskId: ctx.taskId,
      title: String(args.title || 'Monthly Expense Calculator'),
      topic: String(args.topic || 'Monthly Expense Calculator'),
      format: args.format === 'csv' ? 'csv' : 'xlsx',
      headers: Array.isArray(args.headers) ? (args.headers as string[]) : undefined,
      rows: Array.isArray(args.rows) ? (args.rows as Array<Array<string | number>>) : undefined,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'presentation_create',
  description: 'Create a PowerPoint PPTX presentation deck with charts, tables, and notes.',
  permissionLevel: 2,
  permissionReason: 'Create downloadable PPTX presentation in workspace/docs',
  execute: async (args, ctx) => {
    const res = await executePresentationTool({
      taskId: ctx.taskId,
      title: String(args.title || args.topic || 'Presentation Deck'),
      topic: String(args.topic || args.title || 'Space Exploration'),
      slideCount: typeof args.slideCount === 'number' ? args.slideCount : 10,
      useOllama: ctx.useOllama,
      ollamaEndpoint: ctx.ollamaEndpoint,
      ollamaModel: ctx.ollamaModel,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'app_build',
  description: 'Build, compile, run functional tests, repair errors, launch isolated preview, and package ZIP for React/TS, Node, Python, or Web apps.',
  permissionLevel: 2,
  permissionReason: 'Build and execute verified tests inside isolated per-user workspace/apps',
  execute: async (args, ctx) => {
    const stack = (['react-ts', 'node-express', 'python', 'web-ts'].includes(String(args.stack))
      ? String(args.stack)
      : undefined) as 'react-ts' | 'node-express' | 'python' | 'web-ts' | undefined;
    const res = await executeAppBuilderTool({
      taskId: ctx.taskId,
      prompt: String(args.prompt || ''),
      projectName: typeof args.projectName === 'string' ? args.projectName : undefined,
      stack,
      installDependencies: Boolean(args.installDependencies),
      depsApprovalId: typeof args.depsApprovalId === 'string' ? args.depsApprovalId : ctx.approvalId,
      useOllama: ctx.useOllama,
      ollamaEndpoint: ctx.ollamaEndpoint,
      ollamaModel: ctx.ollamaModel,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'research_run',
  description: 'Search live web sources, verify retrieval vs snippets, check reliability, and compile cited report.',
  permissionLevel: 1,
  permissionReason: 'Read-only multi-source web research and local report synthesis',
  execute: async (args, ctx) => {
    const res = await executeResearchTool({
      taskId: ctx.taskId,
      topic: String(args.topic || ''),
      urls: Array.isArray(args.urls) ? args.urls.map(String) : undefined,
      exportFormat:
        args.exportFormat === 'pdf' || args.exportFormat === 'docx' ? args.exportFormat : 'md',
      maxSources: typeof args.maxSources === 'number' ? args.maxSources : 5,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'file_create_folder',
  description: 'Create a folder inside the authorized workspace/files directory.',
  permissionLevel: 2,
  permissionReason: 'Create folder inside authorized workspace',
  execute: async (args) => {
    const res = await executeFileTool({ action: 'create_folder', path: String(args.path || 'project-files') });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'file_write',
  description: 'Create or write a text/code file inside workspace/files.',
  permissionLevel: 2,
  permissionReason: 'Write file inside authorized workspace',
  execute: async (args, ctx) => {
    const res = await executeFileTool({
      action: 'write_file',
      path: String(args.path || 'notes.txt'),
      content: String(args.content ?? ''),
      allowOverwrite: Boolean(args.allowOverwrite),
      taskId: ctx.taskId,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'file_organize',
  description: 'Organize workspace files into categorized subfolders (documents, spreadsheets, code, etc.).',
  permissionLevel: 2,
  permissionReason: 'Reversible file organization inside workspace/files',
  execute: async (args) => {
    const res = await executeFileTool({ action: 'organize', path: String(args.path || '') });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'file_list',
  description: 'List files and folders inside an authorized workspace area.',
  permissionLevel: 1,
  permissionReason: 'Read-only directory listing',
  execute: async (args) => {
    const res = await executeFileTool({
      action: 'list',
      area: (args.area as 'files' | 'docs' | 'apps' | 'browser') || 'files',
      path: String(args.path || ''),
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'file_delete',
  description: 'Delete a file or folder inside workspace/files (requires server-verified Level 4 approval).',
  permissionLevel: 4,
  permissionReason: 'Destructive deletion of workspace file or folder',
  execute: async (args, ctx) => {
    const res = await executeFileTool({
      action: 'delete',
      path: String(args.path || ''),
      approvalId: ctx.approvalId,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_inspect',
  description: 'Inspect local OS capabilities, CLI tools, display status, and Desktop Companion connectivity.',
  permissionLevel: 1,
  permissionReason: 'Read-only environment inspection',
  execute: async (args, ctx) => {
    const res = await executeComputerTool({
      action: (args.action as 'inspect_env' | 'check_app' | 'open_workspace_folder') || 'inspect_env',
      taskId: ctx.taskId,
      appName: typeof args.appName === 'string' ? args.appName : undefined,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_screenshot',
  description: 'Capture live desktop screen observation via the paired Desktop Companion (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Desktop screen capture via paired local Desktop Companion',
  execute: async (_args, ctx) => {
    const res = await executeComputerTool({
      action: 'capture_screenshot',
      taskId: ctx.taskId,
      approvalId: ctx.approvalId,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_mouse_click',
  description: 'Click at screen coordinates via paired Desktop Companion (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Native OS mouse click via paired Desktop Companion',
  execute: async (args, ctx) => {
    const res = await executeComputerTool({
      action: 'mouse_click',
      taskId: ctx.taskId,
      approvalId: ctx.approvalId,
      x: typeof args.x === 'number' ? args.x : undefined,
      y: typeof args.y === 'number' ? args.y : undefined,
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_keyboard_type',
  description: 'Send keyboard text via paired Desktop Companion (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Native OS keyboard input via paired Desktop Companion',
  execute: async (args, ctx) => {
    const res = await executeComputerTool({
      action: 'keyboard_type',
      taskId: ctx.taskId,
      approvalId: ctx.approvalId,
      text: typeof args.text === 'string' ? args.text : '',
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_window_focus',
  description: 'Focus an open desktop window via paired Desktop Companion (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Native OS window focus control via paired Desktop Companion',
  execute: async (args, ctx) => {
    const res = await executeComputerTool({
      action: 'window_focus',
      taskId: ctx.taskId,
      approvalId: ctx.approvalId,
      title: typeof args.title === 'string' ? args.title : '',
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'computer_launch_app',
  description: 'Launch an allowlisted desktop application via paired Desktop Companion (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'Native OS application launch via paired Desktop Companion',
  execute: async (args, ctx) => {
    const res = await executeComputerTool({
      action: 'launch_app',
      taskId: ctx.taskId,
      approvalId: ctx.approvalId,
      appName: typeof args.appName === 'string' ? args.appName : '',
    });
    return res as unknown as Record<string, unknown>;
  },
});

register({
  name: 'legacy_comms_dispatch',
  description: 'Send WhatsApp message or email via Senorita Comms Hub (requires Level 3 approval).',
  permissionLevel: 3,
  permissionReason: 'External communication dispatch to contact',
  execute: async (args, ctx) => {
    if (ctx.onLegacyDirective) {
      const res = await ctx.onLegacyDirective(String(args.prompt || ''));
      return { ok: true, ...res };
    }
    return { ok: false, error: 'Comms handler not attached' };
  },
});

register({
  name: 'legacy_local_directive',
  description: 'Execute smart home, calendar, or local routine command in encrypted vault.',
  permissionLevel: 2,
  permissionReason: 'Reversible local smart home / calendar / vault action',
  execute: async (args, ctx) => {
    if (ctx.onLegacyDirective) {
      const res = await ctx.onLegacyDirective(String(args.prompt || ''));
      return { ok: true, ...res };
    }
    return { ok: false, error: 'Local directive handler not attached' };
  },
});

export function getToolDefinition(name: string): ToolDefinition | undefined {
  return registry.get(name);
}

export function listRegisteredTools(): Array<Pick<ToolDefinition, 'name' | 'description' | 'permissionLevel'>> {
  return Array.from(registry.values()).map((t) => ({
    name: t.name,
    description: t.description,
    permissionLevel: t.permissionLevel,
  }));
}
