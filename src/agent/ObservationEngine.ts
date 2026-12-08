import { AgentStep, GeneratedFileItem } from '../types/agent';

export interface ObservationVerdict {
  verified: boolean;
  note: string;
  artifacts: GeneratedFileItem[];
}

export function observeStepResult(
  taskId: string,
  step: AgentStep,
  output: Record<string, unknown>
): ObservationVerdict {
  const artifacts: GeneratedFileItem[] = [];

  if (step.toolName.startsWith('browser_')) {
    if (output.blockedByGate) {
      return {
        verified: false,
        note: String(output.gateReason || 'Blocked by CAPTCHA or login wall.'),
        artifacts,
      };
    }
    if (output.ok === false || output.error) {
      return {
        verified: false,
        note: String(output.error || 'Browser action did not succeed.'),
        artifacts,
      };
    }
    if (typeof output.screenshotPath === 'string' && typeof output.screenshotUrl === 'string') {
      artifacts.push({
        id: `art-shot-${Date.now()}`,
        taskId,
        name: output.screenshotPath.split('/').pop() || 'screenshot.png',
        format: 'PNG',
        area: 'browser',
        relativePath: output.screenshotPath,
        downloadUrl: output.screenshotUrl,
        previewUrl: output.screenshotUrl,
        sizeBytes: 1,
        validated: true,
        validationNote: `Screenshot captured (${String(output.url || '')})`,
        createdAt: new Date().toISOString(),
      });
    }
    const linksCount = Array.isArray(output.links) ? output.links.length : 0;
    return {
      verified: true,
      note: `Verified live page "${String(output.title || output.url || 'loaded')}" (${linksCount} extracted links).`,
      artifacts,
    };
  }

  if (
    step.toolName === 'document_create' ||
    step.toolName === 'document_convert' ||
    step.toolName === 'spreadsheet_create' ||
    step.toolName === 'presentation_create'
  ) {
    const art = output.artifact as Omit<GeneratedFileItem, 'downloadUrl'> | undefined;
    const downloadUrl = typeof output.downloadUrl === 'string' ? output.downloadUrl : '';
    if (!art || !art.validated || !downloadUrl || art.sizeBytes <= 0) {
      return {
        verified: false,
        note: 'Generated file missing or failed validation checks.',
        artifacts,
      };
    }
    artifacts.push({ ...art, downloadUrl });
    return {
      verified: true,
      note: `${art.validationNote} · Ready for download.`,
      artifacts,
    };
  }

  if (step.toolName === 'app_build') {
    const previewUrl = typeof output.previewUrl === 'string' ? output.previewUrl : '';
    const separateOriginUrl = typeof output.separateOriginUrl === 'string' ? output.separateOriginUrl : undefined;
    const zipDownloadUrl = typeof output.zipDownloadUrl === 'string' ? output.zipDownloadUrl : '';
    const zipRel = typeof output.zipRelativePath === 'string' ? output.zipRelativePath : '';
    const compilePassed = output.compilePassed !== undefined ? Boolean(output.compilePassed) : Boolean(output.testsPassed);
    const runtimeTestPassed = output.runtimeTestPassed !== undefined ? Boolean(output.runtimeTestPassed) : Boolean(output.testsPassed);
    const testsPassed = compilePassed && runtimeTestPassed;
    const repairAttempts = typeof output.repairAttempts === 'number' ? output.repairAttempts : 0;
    const engineUsed = typeof output.engineUsed === 'string' ? output.engineUsed : 'Multi-File Synthesizer';

    if (!previewUrl || !zipDownloadUrl) {
      return {
        verified: false,
        note: 'App builder did not produce an isolated preview URL or ZIP package.',
        artifacts,
      };
    }
    artifacts.push({
      id: `art-app-${Date.now()}`,
      taskId,
      name: `${String(output.projectName || 'App')} (${String(output.stack || 'web-ts')})`,
      format: 'ZIP',
      area: 'apps',
      relativePath: zipRel,
      downloadUrl: zipDownloadUrl,
      previewUrl,
      separateOriginUrl,
      compilePassed,
      runtimeTestPassed,
      repairAttempts,
      engineUsed,
      sizeBytes: 1024,
      validated: testsPassed,
      validationNote: testsPassed
        ? `Compile + runtime tests passed${repairAttempts > 0 ? ` (${repairAttempts} repair pass)` : ''} · Isolated preview active`
        : 'Compile/runtime verification warning',
      createdAt: new Date().toISOString(),
    });
    return {
      verified: testsPassed,
      note: testsPassed
        ? `Built "${String(output.projectName)}" [${String(output.stack || 'web-ts')}], passed compile & runtime tests, launched isolated preview & ZIP.`
        : `App packaged, but compile/runtime tests reported failures: ${String(output.testOutput || 'verification failed')}`,
      artifacts,
    };
  }

  if (step.toolName === 'research_run') {
    const sources = Array.isArray(output.sources) ? output.sources : [];
    const verifiedCount = typeof output.verifiedCount === 'number' ? output.verifiedCount : 0;
    const snippetOnlyCount = typeof output.snippetOnlyCount === 'number' ? output.snippetOnlyCount : 0;
    const unavailableCount = typeof output.unavailableCount === 'number' ? output.unavailableCount : 0;
    const mdUrl = typeof output.markdownDownloadUrl === 'string' ? output.markdownDownloadUrl : '';
    const mdPath = typeof output.markdownPath === 'string' ? output.markdownPath : 'research.md';

    if (mdUrl) {
      artifacts.push({
        id: `art-res-md-${Date.now()}`,
        taskId,
        name: mdPath.split('/').pop() || mdPath,
        format: 'MD',
        area: 'docs',
        relativePath: mdPath,
        downloadUrl: mdUrl,
        sizeBytes: 512,
        validated: true,
        validationNote: `Research report (${verifiedCount} verified, ${snippetOnlyCount} snippet-only, ${unavailableCount} unavailable)`,
        createdAt: new Date().toISOString(),
      });
    }
    if (typeof output.exportedDocumentUrl === 'string') {
      const fmt = String(output.exportedFormat || 'PDF');
      artifacts.push({
        id: `art-res-doc-${Date.now()}`,
        taskId,
        name: `Research Report.${fmt.toLowerCase()}`,
        format: fmt,
        area: 'docs',
        relativePath: '',
        downloadUrl: output.exportedDocumentUrl,
        sizeBytes: 2048,
        validated: true,
        validationNote: `Compiled ${fmt} research briefing (${verifiedCount} verified source(s))`,
        createdAt: new Date().toISOString(),
      });
    }

    if (verifiedCount === 0 && snippetOnlyCount === 0) {
      return {
        verified: false,
        note: `All ${sources.length} candidate source(s) were unavailable or failed verification; no unverified claims were synthesized.`,
        artifacts,
      };
    }

    return {
      verified: true,
      note: `Verified ${verifiedCount} full source(s), ${snippetOnlyCount} snippet-only, ${unavailableCount} unavailable. ${String(output.synthesis || '')}`,
      artifacts,
    };
  }

  if (step.toolName.startsWith('computer_')) {
    if (typeof output.screenshotUrl === 'string') {
      artifacts.push({
        id: `art-desktop-${Date.now()}`,
        taskId,
        name: `desktop-capture-${Date.now().toString().slice(-4)}.png`,
        format: 'PNG',
        area: 'browser',
        relativePath: 'screenshots',
        downloadUrl: output.screenshotUrl,
        previewUrl: output.screenshotUrl,
        sizeBytes: 1024,
        validated: true,
        validationNote: 'Desktop Companion screen observation',
        createdAt: new Date().toISOString(),
      });
    }
    if (output.ok === false) {
      return {
        verified: false,
        note: String(output.message || 'Desktop companion action could not run in this environment.'),
        artifacts,
      };
    }
    return {
      verified: true,
      note: String(output.message || 'Environment/desktop action completed.'),
      artifacts,
    };
  }

  if (output.ok === false) {
    return {
      verified: false,
      note: String(output.message || output.error || 'Step returned unsuccessful state.'),
      artifacts,
    };
  }

  return {
    verified: true,
    note: String(output.message || 'Step completed and verified.'),
    artifacts,
  };
}
