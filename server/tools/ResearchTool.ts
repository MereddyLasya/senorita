import * as cheerio from 'cheerio';
import { createDocumentFile, DocumentSectionInput } from './DocumentTool';
import { writeWorkspaceFile } from './FileTool';
import { runBrowserAction } from './BrowserTool';
import { safeFetch } from '../services/WorkspaceService';
import { isTaskCancelled } from '../services/ProcessRegistry';

export interface ResearchSource {
  title: string;
  requestedUrl: string;
  finalUrl: string;
  url: string;
  httpStatus: number | null;
  contentType: string | null;
  status: 'fetched' | 'snippet_only' | 'unavailable';
  reliability: 'high' | 'medium' | 'low' | 'unverified';
  searchSnippet: string;
  retrievedContent: string;
  summary: string;
  keyPoints: string[];
  failureReason?: string;
}

export interface ResearchReportResult {
  topic: string;
  sources: ResearchSource[];
  verifiedCount: number;
  snippetOnlyCount: number;
  unavailableCount: number;
  synthesis: string;
  conflictsOrGaps: string[];
  markdownPath: string;
  markdownDownloadUrl: string;
  exportedDocumentUrl?: string;
  exportedFormat?: string;
}

async function searchDuckDuckGo(query: string): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const endpoint = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  try {
    const { response } = await safeFetch(endpoint, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      timeoutMs: 10000,
    });
    if (!response.ok) return [];
    const html = await response.text();
    const $ = cheerio.load(html);
    const items: Array<{ title: string; url: string; snippet: string }> = [];

    $('.result').each((_, el) => {
      const a = $(el).find('a.result__a').first();
      const title = a.text().trim();
      let href = a.attr('href') || '';
      const snippet = $(el).find('.result__snippet').text().trim();

      if (href.includes('uddg=')) {
        try {
          const parsed = new URL(href.startsWith('http') ? href : `https://duckduckgo.com${href}`);
          href = parsed.searchParams.get('uddg') || href;
        } catch {
          // keep original
        }
      }

      if (title && /^https?:\/\//i.test(href)) {
        items.push({ title, url: href, snippet });
      }
    });

    return items.slice(0, 8);
  } catch {
    return [];
  }
}

async function searchWikipedia(query: string): Promise<Array<{ title: string; url: string; snippet: string }>> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=4`;
    const { response } = await safeFetch(url, {
      headers: { 'User-Agent': 'SenoritaSpatialOS/2.0 (https://localhost; autonomous-research)' },
      timeoutMs: 8000,
    });
    if (!response.ok) return [];
    const json = (await response.json()) as {
      query?: { search?: Array<{ title: string; snippet: string }> };
    };
    return (json.query?.search || []).map((item) => ({
      title: item.title,
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
      snippet: item.snippet.replace(/<[^>]+>/g, ''),
    }));
  } catch {
    return [];
  }
}

function assessReliability(params: {
  status: 'fetched' | 'snippet_only' | 'unavailable';
  finalUrl: string;
  extractedLength: number;
  keyPointCount: number;
}): 'high' | 'medium' | 'low' | 'unverified' {
  if (params.status !== 'fetched') return 'unverified';
  const isHttps = params.finalUrl.startsWith('https://');
  if (isHttps && params.extractedLength >= 250 && params.keyPointCount >= 2) return 'high';
  if (params.extractedLength >= 80) return 'medium';
  return 'low';
}

async function fetchAndVerifySource(url: string, searchSnippet: string): Promise<ResearchSource> {
  try {
    const isWiki = url.includes('wikipedia.org');
    const { response, finalUrl } = await safeFetch(url, {
      headers: {
        'User-Agent': isWiki
          ? 'SenoritaSpatialOS/2.0 (https://localhost; autonomous-research)'
          : 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      timeoutMs: 9500,
    });

    const contentType = response.headers.get('content-type');
    if (!response.ok) {
      const hasSnippet = Boolean(searchSnippet.trim());
      return {
        title: new URL(finalUrl).hostname,
        requestedUrl: url,
        finalUrl,
        url: finalUrl,
        httpStatus: response.status,
        contentType,
        status: hasSnippet ? 'snippet_only' : 'unavailable',
        reliability: 'unverified',
        searchSnippet,
        retrievedContent: '',
        summary: hasSnippet
          ? `[Search Snippet Only - Full Page Unavailable HTTP ${response.status}] ${searchSnippet}`
          : `Source returned HTTP ${response.status}.`,
        keyPoints: [],
        failureReason: `HTTP ${response.status}`,
      };
    }

    const html = await response.text();
    const $ = cheerio.load(html);
    $('script, style, nav, footer, noscript').remove();

    const title = ($('title').first().text() || new URL(finalUrl).hostname).replace(/\s+/g, ' ').trim();
    const paragraphs = $('p, li')
      .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter((t) => t.length > 45 && t.length < 480);

    const unique = Array.from(new Set(paragraphs)).slice(0, 6);
    const retrievedContent = unique.join(' ').trim();

    if (retrievedContent.length < 40) {
      const hasSnippet = Boolean(searchSnippet.trim());
      return {
        title,
        requestedUrl: url,
        finalUrl,
        url: finalUrl,
        httpStatus: response.status,
        contentType,
        status: hasSnippet ? 'snippet_only' : 'unavailable',
        reliability: 'unverified',
        searchSnippet,
        retrievedContent: '',
        summary: hasSnippet
          ? `[Search Snippet Only - Minimal Retrieved Text] ${searchSnippet}`
          : 'Page returned HTTP 200 but contained insufficient extractable prose.',
        keyPoints: [],
        failureReason: 'Insufficient extractable prose (possibly client-rendered SPA or paywall)',
      };
    }

    const summary = unique.slice(0, 2).join(' ').slice(0, 500);
    return {
      title,
      requestedUrl: url,
      finalUrl,
      url: finalUrl,
      httpStatus: response.status,
      contentType,
      status: 'fetched',
      reliability: assessReliability({
        status: 'fetched',
        finalUrl,
        extractedLength: retrievedContent.length,
        keyPointCount: unique.length,
      }),
      searchSnippet,
      retrievedContent: retrievedContent.slice(0, 2000),
      summary,
      keyPoints: unique.slice(0, 4),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Fetch error';
    const hasSnippet = Boolean(searchSnippet.trim());
    return {
      title: url,
      requestedUrl: url,
      finalUrl: url,
      url,
      httpStatus: null,
      contentType: null,
      status: hasSnippet ? 'snippet_only' : 'unavailable',
      reliability: 'unverified',
      searchSnippet,
      retrievedContent: '',
      summary: hasSnippet ? `[Search Snippet Only - Retrieval Failed: ${reason}] ${searchSnippet}` : reason,
      keyPoints: [],
      failureReason: reason,
    };
  }
}

export async function runAutonomousResearch(params: {
  taskId: string;
  userId?: string;
  topic: string;
  urls?: string[];
  exportFormat?: 'pdf' | 'docx' | 'md';
  maxSources?: number;
}): Promise<ResearchReportResult> {
  const userId = params.userId || 'default';
  const maxSources = Math.max(2, Math.min(8, params.maxSources || 5));
  const candidateList: Array<{ title: string; url: string; snippet: string }> = [];

  if (params.urls && params.urls.length > 0) {
    for (const u of params.urls) {
      candidateList.push({ title: u, url: u, snippet: '' });
    }
  } else {
    const [ddgResults, wikiResults] = await Promise.all([
      searchDuckDuckGo(params.topic),
      searchWikipedia(params.topic),
    ]);

    const seen = new Set<string>();
    for (const r of [...ddgResults, ...wikiResults]) {
      if (!seen.has(r.url)) {
        seen.add(r.url);
        candidateList.push(r);
      }
    }

    if (candidateList.length < 2 && !isTaskCancelled(params.taskId)) {
      const browserSnap = await runBrowserAction({
        taskId: params.taskId,
        userId,
        action: 'search',
        query: params.topic,
      });
      for (const link of browserSnap.links) {
        if (!seen.has(link.href) && !link.href.includes('duckduckgo.com')) {
          seen.add(link.href);
          candidateList.push({ title: link.text, url: link.href, snippet: '' });
        }
      }
    }
  }

  const chosen = candidateList.slice(0, maxSources);
  const sources: ResearchSource[] = [];
  for (const c of chosen) {
    if (isTaskCancelled(params.taskId)) break;
    sources.push(await fetchAndVerifySource(c.url, c.snippet));
    if (c.url.includes('wikipedia.org')) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  const verifiedCount = sources.filter((s) => s.status === 'fetched').length;
  const snippetOnlyCount = sources.filter((s) => s.status === 'snippet_only').length;
  const unavailableCount = sources.filter((s) => s.status === 'unavailable').length;
  const conflictsOrGaps: string[] = [];

  if (sources.length === 0) {
    conflictsOrGaps.push(
      'External search endpoints returned zero accessible results in this network environment; no fabricated sources were added.'
    );
  }
  if (snippetOnlyCount > 0) {
    conflictsOrGaps.push(
      `${snippetOnlyCount} candidate source(s) had search snippets only because full-page retrieval failed or returned minimal prose; they are NOT counted as verified sources.`
    );
  }
  if (unavailableCount > 0) {
    conflictsOrGaps.push(
      `${unavailableCount} source(s) could not be reached (${sources
        .filter((s) => s.status === 'unavailable')
        .map((s) => `${s.requestedUrl} [${s.failureReason || 'unreachable'}]`)
        .join(', ')}).`
    );
  }

  const synthesis =
    verifiedCount > 0
      ? `Compiled ${verifiedCount} verified live source(s) on "${params.topic}" (${snippetOnlyCount} snippet-only, ${unavailableCount} unavailable). All verified findings cite HTTP status, final resolved URLs, and extracted content.`
      : `Attempted live research on "${params.topic}", but 0 of ${sources.length} candidate source(s) could be fully retrieved and verified. See retrieval failure notes below.`;

  const mdLines: string[] = [
    `# Research & Comparison Report: ${params.topic}`,
    '',
    `Generated: ${new Date().toISOString()}`,
    `Verified Full-Page Sources: ${verifiedCount} / ${sources.length} (Snippet-Only: ${snippetOnlyCount}, Unavailable: ${unavailableCount})`,
    '',
    '## Executive Synthesis',
    synthesis,
    '',
    '## Verified Source-by-Source Findings',
    '',
  ];

  sources.forEach((src, i) => {
    mdLines.push(`### ${i + 1}. ${src.title}`);
    mdLines.push(`- Requested URL: ${src.requestedUrl}`);
    mdLines.push(`- Final URL: ${src.finalUrl}`);
    mdLines.push(`- HTTP Status: ${src.httpStatus ?? 'N/A'} | Verification: ${src.status} | Reliability: ${src.reliability}`);
    if (src.failureReason) {
      mdLines.push(`- Retrieval Failure: ${src.failureReason}`);
    }
    if (src.searchSnippet) {
      mdLines.push(`- Search Snippet (Unverified Context): ${src.searchSnippet}`);
    }
    if (src.status === 'fetched') {
      mdLines.push(`- Verified Retrieved Content Summary: ${src.summary}`);
      for (const kp of src.keyPoints) {
        mdLines.push(`  - ${kp}`);
      }
    }
    mdLines.push('');
  });

  if (conflictsOrGaps.length > 0) {
    mdLines.push('## Verification Gaps, Snippets & Retrieval Failures');
    for (const g of conflictsOrGaps) mdLines.push(`- ${g}`);
    mdLines.push('');
  }

  const mdFile = writeWorkspaceFile(
    `research-${params.topic.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 36)}-${Date.now().toString().slice(-4)}.md`,
    mdLines.join('\n'),
    { area: 'docs', taskId: params.taskId, userId }
  );

  let exportedDocumentUrl: string | undefined;
  let exportedFormat: string | undefined;

  if (params.exportFormat === 'pdf' || params.exportFormat === 'docx') {
    const sections: DocumentSectionInput[] = [
      {
        heading: 'Executive Synthesis & Verification Tally',
        paragraphs: [synthesis],
        bullets: conflictsOrGaps.length > 0 ? conflictsOrGaps : undefined,
      },
      {
        heading: 'Source Verification & Reliability Matrix',
        paragraphs: ['Distinguishes verified full-page extractions from search snippets and retrieval failures.'],
        table: {
          headers: ['Source', 'HTTP / Status', 'Reliability', 'Final URL'],
          rows:
            sources.length > 0
              ? sources.map((s) => [
                  s.title.slice(0, 28),
                  `${s.httpStatus ?? '-'} / ${s.status}`,
                  s.reliability,
                  s.finalUrl.slice(0, 52),
                ])
              : [['No accessible sources', 'N/A / unavailable', 'unverified', 'None']],
        },
      },
      ...sources.map((s) => ({
        heading: `${s.title.slice(0, 54)} (${s.status})`,
        paragraphs: [
          `Final URL: ${s.finalUrl} | HTTP: ${s.httpStatus ?? 'N/A'} | Reliability: ${s.reliability}`,
          s.status === 'fetched' ? s.summary : s.failureReason || s.summary,
        ],
        bullets: s.status === 'fetched' ? s.keyPoints : s.searchSnippet ? [`Snippet only: ${s.searchSnippet}`] : [],
      })),
    ];

    const docRes = await createDocumentFile({
      taskId: params.taskId,
      userId,
      title: `Research Report: ${params.topic}`,
      topic: params.topic,
      format: params.exportFormat,
      pageCount: Math.max(3, sources.length + 1),
      sections,
    });
    exportedDocumentUrl = docRes.downloadUrl;
    exportedFormat = params.exportFormat.toUpperCase();
  }

  return {
    topic: params.topic,
    sources,
    verifiedCount,
    snippetOnlyCount,
    unavailableCount,
    synthesis,
    conflictsOrGaps,
    markdownPath: mdFile.relativePath,
    markdownDownloadUrl: mdFile.downloadUrl || '',
    exportedDocumentUrl,
    exportedFormat,
  };
}
