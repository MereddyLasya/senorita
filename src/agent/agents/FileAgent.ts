import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

export const FileAgent: SpecializedAgent = {
  role: 'file',
  displayName: 'File Management Agent',
  description: 'Organizes, creates, reads, moves, extracts, and safely deletes files within per-user confined directories.',
  supportedTools: ['file_create_folder', 'file_write', 'file_organize', 'file_list', 'file_delete'],
  canHandle: (intent: AnalyzedIntent) => intent.primaryDomain === 'file_management',
  planSteps: (intent: AnalyzedIntent): AgentPlanDraftStep[] => {
    const lower = intent.rawPrompt.toLowerCase();
    if (/\bdelete\b|\bremove\b/i.test(lower)) {
      const targetMatch = intent.rawPrompt.match(/(?:delete|remove)\s+(?:the\s+)?(?:file|folder)?\s*["']?([^\s"']+)["']?/i);
      return [
        {
          title: `Delete workspace item "${targetMatch?.[1] || 'target'}"`,
          toolName: 'file_delete',
          agentRole: 'file',
          stepTimeoutMs: 30_000,
          args: {
            path: targetMatch?.[1] || '',
          },
        },
      ];
    }

    const folder = intent.entities.folderName || 'project-files';
    if (lower.includes('organize')) {
      return [
        {
          title: `Create authorized folder "${folder}"`,
          toolName: 'file_create_folder',
          agentRole: 'file',
          args: { path: folder },
        },
        {
          title: `Seed starter project files inside "${folder}"`,
          toolName: 'file_write',
          agentRole: 'file',
          args: {
            path: `${folder}/project-brief.md`,
            content: `# Project Brief\n\nInitialized by Senorita File Agent on ${new Date().toISOString()}\n`,
            allowOverwrite: true,
          },
        },
        {
          title: `Write metrics sheet inside "${folder}"`,
          toolName: 'file_write',
          agentRole: 'file',
          args: {
            path: `${folder}/metrics.csv`,
            content: 'Item,Status,Score\nArchitecture,Ready,98\nTests,Verified,100\n',
            allowOverwrite: true,
          },
        },
        {
          title: `Write configuration script inside "${folder}"`,
          toolName: 'file_write',
          agentRole: 'file',
          args: {
            path: `${folder}/config.json`,
            content: JSON.stringify({ workspace: folder, isolated: true, createdAt: new Date().toISOString() }, null, 2),
            allowOverwrite: true,
          },
        },
        {
          title: `Organize files inside "${folder}" by type`,
          toolName: 'file_organize',
          agentRole: 'file',
          args: { path: folder },
        },
        {
          title: `Verify organized directory structure`,
          toolName: 'file_list',
          agentRole: 'file',
          args: { area: 'files', path: folder },
        },
      ];
    }

    return [
      {
        title: `Create workspace folder "${folder}"`,
        toolName: 'file_create_folder',
        agentRole: 'file',
        args: { path: folder },
      },
      {
        title: `Verify folder listing`,
        toolName: 'file_list',
        agentRole: 'file',
        args: { area: 'files', path: folder },
      },
    ];
  },
};
