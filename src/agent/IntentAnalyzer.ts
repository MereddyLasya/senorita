import { AgentDomain, AnalyzedIntent } from '../types/agent';
import { FollowUpContext } from './MemoryManager';

export function analyzeIntent(rawPrompt: string, followUp: FollowUpContext | null = null): AnalyzedIntent {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();

  // Check for follow-up modifications ("make it 15 slides", "export that as pdf", "convert it to docx")
  const isFollowUpPhrase =
    Boolean(followUp) &&
    (/^(make|change|convert|export|save|turn|update)\s+(it|that|this)\b/i.test(lower) ||
      /^(also|and)\s+/i.test(lower));

  const pageMatch = lower.match(/(\d{1,2})\s*[-\s]?pages?/);
  const slideMatch = lower.match(/(\d{1,2})\s*[-\s]?slides?/);
  const urlMatches = prompt.match(/https?:\/\/[^\s]+/gi) || [];

  // 1. Follow-up handling
  if (isFollowUpPhrase && followUp) {
    if (lower.includes('pdf') && followUp.lastArtifactPath && followUp.lastArtifactArea) {
      return {
        rawPrompt: prompt,
        primaryDomain: 'document',
        secondaryDomains: [],
        summary: `Convert previous output "${followUp.lastArtifactPath}" into PDF`,
        entities: {
          topic: followUp.lastTopic || 'Converted Document',
          format: 'pdf',
          pageCount: pageMatch ? Number(pageMatch[1]) : undefined,
          isFollowUp: true,
        },
        dependencies: ['document_convert_or_create'],
        expectedOutput: 'Validated downloadable PDF file',
      };
    }

    if (slideMatch && followUp.lastTopic) {
      return {
        rawPrompt: prompt,
        primaryDomain: 'presentation',
        secondaryDomains: [],
        summary: `Regenerate ${slideMatch[1]}-slide presentation on "${followUp.lastTopic}"`,
        entities: {
          topic: followUp.lastTopic,
          format: 'pptx',
          slideCount: Number(slideMatch[1]),
          isFollowUp: true,
        },
        dependencies: ['presentation_create'],
        expectedOutput: `${slideMatch[1]}-slide PowerPoint PPTX file`,
      };
    }
  }

  // 2. Research + optional PDF/DOCX export ("research ... and create a report/pdf")
  if (
    lower.includes('research') ||
    lower.includes('compare') ||
    lower.includes('comparison report') ||
    (lower.includes('find information') && lower.includes('report')) ||
    (urlMatches.length >= 2 && (lower.includes('price') || lower.includes('compare')))
  ) {
    const exportFormat: 'pdf' | 'docx' | 'md' = lower.includes('pdf')
      ? 'pdf'
      : lower.includes('docx') || lower.includes('word')
        ? 'docx'
        : 'md';
    const topic = extractTopic(prompt, /^(?:please\s+)?(?:research|find information about|compare)\s+/i, /\s+and\s+(?:prepare|create|make|export).*$/i);
    return {
      rawPrompt: prompt,
      primaryDomain: 'research',
      secondaryDomains: exportFormat !== 'md' ? ['document'] : [],
      summary: `Conduct multi-source live research on "${topic}" and export ${exportFormat.toUpperCase()} report`,
      entities: {
        topic,
        urls: urlMatches.length > 0 ? urlMatches : undefined,
        format: exportFormat,
      },
      dependencies: ['web_search', 'page_extraction', 'report_compilation'],
      expectedOutput: `Verified sources + structured ${exportFormat.toUpperCase()} comparison report`,
    };
  }

  // 3. Browser automation ("open youtube and search...", "open https://...", "visit website")
  if (
    lower.includes('youtube') ||
    urlMatches.length === 1 ||
    /^(open|visit|browse|go to|search)\s+(google|youtube|https?:\/\/|website)/i.test(lower)
  ) {
    let query = '';
    const ytMatch = prompt.match(/youtube.*?(?:search(?:\s+for)?|find)\s+(.+)$/i);
    if (ytMatch) query = ytMatch[1].trim();
    else if (lower.includes('youtube')) {
      query = prompt.replace(/.*youtube\s*/i, '').replace(/^(and|to|for)\s+/i, '').trim() || 'latest tutorials';
    } else {
      const sMatch = prompt.match(/search(?:\s+google)?(?:\s+for)?\s+(.+)$/i);
      if (sMatch) query = sMatch[1].trim();
    }

    return {
      rawPrompt: prompt,
      primaryDomain: 'browser',
      secondaryDomains: [],
      summary: lower.includes('youtube')
        ? `Open YouTube in Playwright Chromium and search for "${query}"`
        : urlMatches[0]
          ? `Open ${urlMatches[0]} in Playwright browser and inspect DOM`
          : `Search web via Playwright for "${query}"`,
      entities: {
        url: urlMatches[0],
        query: query || prompt,
      },
      dependencies: ['playwright_chromium'],
      expectedOutput: 'Live browser page snapshot, extracted links/DOM, and screenshot',
    };
  }

  // 4. Presentation (PPTX / slides / PowerPoint)
  if (
    lower.includes('powerpoint') ||
    lower.includes('pptx') ||
    lower.includes('presentation') ||
    lower.includes('slide deck') ||
    Boolean(slideMatch)
  ) {
    const topic = extractTopic(
      prompt,
      /^(?:create|build|make|prepare|generate)\s+(?:a|an)?\s*(?:\d+\s*[-\s]?slide\s+)?(?:powerpoint\s+)?(?:presentation|slide\s*deck|slides)\s*(?:about|on|for)?\s*/i
    );
    return {
      rawPrompt: prompt,
      primaryDomain: 'presentation',
      secondaryDomains: [],
      summary: `Create ${slideMatch ? slideMatch[1] : '10'}-slide PowerPoint deck about "${topic}"`,
      entities: {
        topic,
        format: 'pptx',
        slideCount: slideMatch ? Number(slideMatch[1]) : 10,
      },
      dependencies: ['pptxgenjs'],
      expectedOutput: 'Downloadable validated .pptx presentation file',
    };
  }

  // 5. Spreadsheet (Excel / XLSX / CSV / Budget / Expense calculator)
  if (
    lower.includes('excel') ||
    lower.includes('xlsx') ||
    lower.includes('spreadsheet') ||
    lower.includes('csv') ||
    (lower.includes('calculator') && (lower.includes('budget') || lower.includes('expense')))
  ) {
    const format: 'xlsx' | 'csv' = lower.includes('csv') ? 'csv' : 'xlsx';
    const topic = extractTopic(
      prompt,
      /^(?:create|build|make|prepare|generate)\s+(?:a|an)?\s*(?:excel\s+)?(?:spreadsheet|workbook|csv)?\s*(?:with|for|about)?\s*/i
    );
    return {
      rawPrompt: prompt,
      primaryDomain: 'spreadsheet',
      secondaryDomains: [],
      summary: `Generate ${format.toUpperCase()} workbook with live formulas for "${topic}"`,
      entities: {
        topic,
        format,
      },
      dependencies: ['exceljs'],
      expectedOutput: `Downloadable validated .${format} spreadsheet with formulas`,
    };
  }

  // 6. Document Creation & Conversion (PDF, DOCX, Resume, Proposal, Report, Convert)
  if (
    lower.includes('pdf') ||
    lower.includes('docx') ||
    lower.includes('word doc') ||
    lower.includes('resume') ||
    lower.includes('business proposal') ||
    lower.includes('convert')
  ) {
    const format: 'pdf' | 'docx' | 'txt' | 'md' = lower.includes('docx') || lower.includes('word')
      ? 'docx'
      : lower.includes('markdown')
        ? 'md'
        : 'pdf';
    const topic = extractTopic(
      prompt,
      /^(?:create|prepare|make|generate|write|convert)\s+(?:a|an|my)?\s*(?:\d+\s*[-\s]?page\s+)?(?:professional\s+)?(?:pdf|docx|document|resume|business proposal)?\s*(?:about|on|for|in)?\s*/i
    );
    return {
      rawPrompt: prompt,
      primaryDomain: 'document',
      secondaryDomains: [],
      summary: `Generate ${pageMatch ? `${pageMatch[1]}-page ` : ''}${format.toUpperCase()} document on "${topic}"`,
      entities: {
        topic,
        format,
        pageCount: pageMatch ? Number(pageMatch[1]) : format === 'pdf' ? 6 : 3,
      },
      dependencies: [format === 'docx' ? 'docx' : 'pdfkit'],
      expectedOutput: `Downloadable validated .${format} file`,
    };
  }

  // 7. File & Folder Management ("create a folder", "organize files", "extract zip", "delete file")
  if (
    lower.includes('folder') ||
    lower.includes('directory') ||
    lower.includes('organize') ||
    lower.includes('zip archive') ||
    lower.includes('extract zip') ||
    /\b(rename|copy|move|delete)\s+(the\s+)?file/i.test(lower)
  ) {
    const folderMatch = prompt.match(/folder\s+(?:named|called)?\s*["']?([a-zA-Z0-9_-]+)["']?/i);
    return {
      rawPrompt: prompt,
      primaryDomain: 'file_management',
      secondaryDomains: [],
      summary: `Execute sandboxed workspace file management: "${prompt}"`,
      entities: {
        folderName: folderMatch ? folderMatch[1] : 'project-files',
        topic: prompt,
      },
      dependencies: ['workspace_fs'],
      expectedOutput: 'Organized workspace folders and verified file listing',
    };
  }

  // 8. Autonomous App & Website Builder ("build a portfolio website", "create an e-commerce website", "make an interactive 3d website")
  if (
    /\b(website|web app|application|portfolio|e-commerce|ecommerce|storefront|finance app|dashboard|task management|3d site|3d website)\b/i.test(lower) &&
    /\b(build|create|make|generate|develop|launch)\b/i.test(lower)
  ) {
    return {
      rawPrompt: prompt,
      primaryDomain: 'app_builder',
      secondaryDomains: [],
      summary: `Scaffold, test, launch preview, and package ZIP for "${prompt}"`,
      entities: {
        appPrompt: prompt,
        topic: prompt,
      },
      dependencies: ['isolated_workspace', 'node_test', 'jszip'],
      expectedOutput: 'Tested multi-file application, live preview URL, and downloadable ZIP',
    };
  }

  // 9. Computer inspection / desktop controls
  if (
    lower.includes('computer') ||
    lower.includes('system info') ||
    lower.includes('check installed') ||
    lower.includes('desktop')
  ) {
    return {
      rawPrompt: prompt,
      primaryDomain: 'computer',
      secondaryDomains: [],
      summary: `Inspect local runtime environment and authorized desktop capabilities`,
      entities: { topic: prompt },
      dependencies: ['computer_tool'],
      expectedOutput: 'Environment capability report',
    };
  }

  // 10. Existing Smart Home / Comms / Calendar / General fallback
  let primaryDomain: AgentDomain = 'general';
  if (/light|thermostat|lock|blind|shade|climate/i.test(lower)) primaryDomain = 'smart_home';
  else if (/whatsapp|call|email|mail/i.test(lower)) primaryDomain = 'comms';
  else if (/calendar|meeting|schedule/i.test(lower)) primaryDomain = 'calendar';

  return {
    rawPrompt: prompt,
    primaryDomain,
    secondaryDomains: [],
    summary: `Process directive: ${prompt}`,
    entities: { topic: prompt },
    dependencies: ['local_core'],
    expectedOutput: 'Verified execution response',
  };
}

function extractTopic(prompt: string, prefixPattern: RegExp, suffixPattern?: RegExp): string {
  let out = prompt.replace(prefixPattern, '').trim();
  if (suffixPattern) {
    out = out.replace(suffixPattern, '').trim();
  }
  out = out.replace(/\b(in\s+docx\s+format|in\s+pdf\s+format|and\s+launch.*)$/i, '').trim();
  return out || prompt;
}
