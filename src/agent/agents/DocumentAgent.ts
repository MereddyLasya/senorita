import { AnalyzedIntent } from '../../types/agent';
import { AgentPlanDraftStep, SpecializedAgent } from './types';

function formatTitle(raw: string): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Senorita Output';
  return clean.slice(0, 64).replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DocumentAgent: SpecializedAgent = {
  role: 'document',
  displayName: 'Document & Deck Agent',
  description: 'Creates validated PDF, DOCX, Markdown, TXT, and PowerPoint PPTX artifacts with structure checks.',
  supportedTools: ['document_create', 'document_convert', 'presentation_create'],
  canHandle: (intent: AnalyzedIntent) =>
    intent.primaryDomain === 'document' || intent.primaryDomain === 'presentation',
  planSteps: (intent, context): AgentPlanDraftStep[] => {
    if (intent.primaryDomain === 'presentation') {
      return [
        {
          title: `Create ${intent.entities.slideCount || 10}-slide PPTX deck`,
          toolName: 'presentation_create',
          agentRole: 'document',
          stepTimeoutMs: 45_000,
          args: {
            title: formatTitle(intent.entities.topic || 'Presentation Deck'),
            topic: intent.entities.topic || intent.rawPrompt,
            slideCount: intent.entities.slideCount || 10,
          },
        },
      ];
    }

    if (
      intent.entities.isFollowUp &&
      context.followUpLastArtifactPath &&
      (context.followUpLastArtifactArea === 'files' || context.followUpLastArtifactArea === 'docs') &&
      /\.(md|txt)$/i.test(context.followUpLastArtifactPath)
    ) {
      return [
        {
          title: `Convert ${context.followUpLastArtifactPath} to PDF`,
          toolName: 'document_convert',
          agentRole: 'document',
          stepTimeoutMs: 35_000,
          args: {
            sourceArea: context.followUpLastArtifactArea,
            sourcePath: context.followUpLastArtifactPath,
            targetFormat: 'pdf',
          },
        },
      ];
    }

    const fmt = intent.entities.format || 'pdf';
    return [
      {
        title: `Generate validated ${fmt.toUpperCase()} document`,
        toolName: 'document_create',
        agentRole: 'document',
        stepTimeoutMs: 45_000,
        args: {
          title: formatTitle(intent.entities.topic || 'Senorita Document'),
          topic: intent.entities.topic || intent.rawPrompt,
          format: fmt,
          pageCount: intent.entities.pageCount || (fmt === 'pdf' ? 6 : 3),
        },
      },
    ];
  },
};
