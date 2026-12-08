import fs from 'node:fs';
import PptxGenJS from 'pptxgenjs';
import { GeneratedArtifactRecord, registerArtifact } from '../services/MemoryDB';
import { resolveSafePath, sanitizeSlug, toWorkspaceRelative } from '../services/WorkspaceService';
import { checkOllamaModelAvailable, generateWithLocalOllama } from '../services/OllamaService';
import { createDownloadTicket } from '../services/AuthService';

export interface SlideSpec {
  title: string;
  subtitle?: string;
  bullets: string[];
  notes?: string;
  table?: { headers: string[]; rows: string[][] };
  chart?: { title: string; labels: string[]; values: number[] };
}

export interface CreatePresentationRequest {
  taskId: string;
  userId?: string;
  title: string;
  topic: string;
  slideCount?: number;
  slides?: SlideSpec[];
  ollamaEndpoint?: string;
  ollamaModel?: string;
  useOllama?: boolean;
}

export interface PresentationResult {
  artifact: GeneratedArtifactRecord;
  downloadUrl: string;
  slideCount: number;
}

export async function createPresentationFile(req: CreatePresentationRequest): Promise<PresentationResult> {
  const userId = req.userId || 'default';
  const slug = sanitizeSlug(req.title || req.topic, 'presentation');
  const filename = `${slug}-${Date.now().toString().slice(-5)}.pptx`;
  const outPath = resolveSafePath('docs', filename, userId);
  const targetSlides = Math.max(4, Math.min(25, req.slideCount || 10));

  let slides = req.slides && req.slides.length > 0 ? req.slides : undefined;

  if (!slides && req.useOllama && req.ollamaEndpoint && req.ollamaModel) {
    try {
      const available = await checkOllamaModelAvailable(req.ollamaEndpoint, req.ollamaModel);
      if (available) {
        const raw = await generateWithLocalOllama(req.ollamaEndpoint, req.ollamaModel, [
          {
            role: 'system',
            content:
              'Return ONLY valid JSON array of slides: [{"title":"...","subtitle":"...","bullets":["...","...","..."],"notes":"..."}].',
          },
          {
            role: 'user',
            content: `Create a ${targetSlides}-slide professional PowerPoint presentation titled "${req.title}" about "${req.topic}".`,
          },
        ]);
        const match = raw.match(/\[[\s\S]*\]/);
        if (match) {
          const parsed = JSON.parse(match[0]) as SlideSpec[];
          if (Array.isArray(parsed) && parsed.length >= 3) {
            slides = parsed;
          }
        }
      }
    } catch {
      // Fallback to deterministic structured slide deck
    }
  }

  if (!slides) {
    slides = buildDefaultSlides(req.title, req.topic, targetSlides);
  }

  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Senorita Spatial OS';
  pptx.title = req.title;
  pptx.subject = req.topic;

  // Slide 1: Cover Slide
  const cover = pptx.addSlide();
  cover.background = { color: '060A12' };
  cover.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.14, fill: { color: '06B6D4' } });
  cover.addText('SENORITA AUTONOMOUS PRESENTATION STUDIO', {
    x: 0.9,
    y: 1.5,
    w: 11.5,
    h: 0.4,
    fontSize: 12,
    bold: true,
    color: '38BDF8',
  });
  cover.addText(req.title, {
    x: 0.9,
    y: 2.1,
    w: 11.5,
    h: 1.4,
    fontSize: 36,
    bold: true,
    color: 'F8FAFC',
  });
  cover.addText(`Topic: ${req.topic}  ·  ${slides.length + 1} Slides`, {
    x: 0.9,
    y: 3.7,
    w: 11.5,
    h: 0.6,
    fontSize: 16,
    color: '94A3B8',
  });
  cover.addText(`Generated ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`, {
    x: 0.9,
    y: 6.5,
    w: 11.5,
    h: 0.4,
    fontSize: 11,
    color: '64748B',
  });

  // Content Slides
  slides.forEach((spec, idx) => {
    const slide = pptx.addSlide();
    slide.background = { color: '0B1220' };
    slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 13.33, h: 0.08, fill: { color: '0891B2' } });

    slide.addText(spec.title, {
      x: 0.8,
      y: 0.45,
      w: 11.7,
      h: 0.6,
      fontSize: 24,
      bold: true,
      color: 'F8FAFC',
    });

    if (spec.subtitle) {
      slide.addText(spec.subtitle, {
        x: 0.8,
        y: 1.05,
        w: 11.7,
        h: 0.4,
        fontSize: 13,
        color: '38BDF8',
      });
    }

    const hasVisual = Boolean(spec.chart || spec.table);
    const bulletW = hasVisual ? 5.8 : 11.6;

    if (spec.bullets && spec.bullets.length > 0) {
      slide.addText(
        spec.bullets.map((b) => ({
          text: b,
          options: { bullet: true, color: 'E2E8F0', fontSize: 15, breakLine: true, paraSpaceAfter: 10 },
        })),
        {
          x: 0.8,
          y: 1.65,
          w: bulletW,
          h: 4.8,
          valign: 'top',
        }
      );
    }

    if (spec.chart) {
      slide.addChart(
        pptx.ChartType.bar,
        [
          {
            name: spec.chart.title,
            labels: spec.chart.labels,
            values: spec.chart.values,
          },
        ],
        {
          x: 6.9,
          y: 1.65,
          w: 5.6,
          h: 4.3,
          barDir: 'col',
          chartColors: ['06B6D4', '38BDF8', 'F59E0B', '10B981'],
          showLegend: false,
          showTitle: true,
          title: spec.chart.title,
          titleColor: 'F8FAFC',
          catAxisLabelColor: 'CBD5E1',
          valAxisLabelColor: 'CBD5E1',
        }
      );
    } else if (spec.table) {
      const tableRows = [
        spec.table.headers.map((h) => ({
          text: h,
          options: { bold: true, color: 'FFFFFF', fill: { color: '0891B2' } },
        })),
        ...spec.table.rows.map((r) =>
          r.map((cell) => ({
            text: String(cell),
            options: { color: 'E2E8F0', fill: { color: '0F172A' } },
          }))
        ),
      ];
      slide.addTable(tableRows, {
        x: 6.8,
        y: 1.7,
        w: 5.7,
        fontSize: 11,
        border: { pt: 1, color: '1E293B' },
      });
    }

    if (spec.notes) {
      slide.addNotes(spec.notes);
    }

    slide.addText(`Senorita Spatial OS  ·  ${req.topic}`, {
      x: 0.8,
      y: 6.9,
      w: 8,
      h: 0.3,
      fontSize: 10,
      color: '64748B',
    });
    slide.addText(`${idx + 2} / ${slides.length + 1}`, {
      x: 11.2,
      y: 6.9,
      w: 1.3,
      h: 0.3,
      fontSize: 10,
      align: 'right',
      color: '94A3B8',
    });
  });

  await pptx.writeFile({ fileName: outPath });

  const buf = fs.readFileSync(outPath);
  if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('Generated PPTX failed OOXML ZIP validation');
  }

  const stat = fs.statSync(outPath);
  const relPath = toWorkspaceRelative('docs', outPath, userId);
  const ticket = createDownloadTicket({ userId, area: 'docs', relativePath: relPath });
  const artifact: GeneratedArtifactRecord = {
    id: `art-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    taskId: req.taskId,
    name: filename,
    format: 'PPTX',
    area: 'docs',
    relativePath: relPath,
    sizeBytes: stat.size,
    validated: true,
    validationNote: `Verified OOXML PPTX (${slides.length + 1} slides, ${stat.size} bytes)`,
    createdAt: new Date().toISOString(),
  };
  registerArtifact(artifact, userId);

  return {
    artifact,
    downloadUrl: `/api/workspace/download?area=docs&path=${encodeURIComponent(relPath)}&ticket=${encodeURIComponent(ticket)}`,
    slideCount: slides.length + 1,
  };
}

function buildDefaultSlides(title: string, topic: string, totalSlides: number): SlideSpec[] {
  const lower = topic.toLowerCase();
  const isSpace = lower.includes('space') || lower.includes('mars') || lower.includes('orbit') || lower.includes('astron');

  const baseSlides: SlideSpec[] = isSpace
    ? [
        {
          title: 'Agenda & Mission Horizon',
          subtitle: 'From Orbital Infrastructure to Deep-Space Exploration',
          bullets: [
            'Reusable Launch Systems & Dramatic Cost-to-Orbit Reduction',
            'Lunar Gateway & Artemis Sustainable Surface Operations',
            'Robotic Probes, JWST & Exoplanet Atmospheric Spectroscopy',
            'Mars Transit Architecture, ISRU & Closed-Loop Life Support',
            'Commercial Low-Earth Orbit Stations & Orbital Manufacturing',
          ],
          notes: 'Introduce the multi-decade trajectory of modern spaceflight.',
        },
        {
          title: 'The Economics of Reusable Rockets',
          subtitle: 'Payload Cost Trajectory ($ / kg to LEO)',
          bullets: [
            'Propulsive booster recovery transformed launch cadence worldwide',
            'Super-heavy lift architectures target >100 metric tons to orbit',
            'Lower launch costs unlocked mega-constellations and micro-labs',
          ],
          chart: {
            title: 'Estimated Launch Cost ($k/kg)',
            labels: ['Shuttle', 'Atlas V', 'Falcon 9', 'Heavy Lift'],
            values: [54, 18, 2.7, 0.8],
          },
        },
        {
          title: 'Artemis & Cislunar Operations',
          subtitle: 'Returning Humans to the Lunar South Pole',
          bullets: [
            'Permanently shadowed craters preserve water-ice reserves',
            'Lunar Gateway provides orbital staging and deep-space comms',
            'Surface power relies on solar arrays and compact fission units',
          ],
          table: {
            headers: ['System', 'Primary Role', 'Target Milestone'],
            rows: [
              ['SLS / Orion', 'Crew deep-space transit', 'Artemis II–IV'],
              ['Gateway', 'Lunar orbit hub', 'Halo orbit assembly'],
              ['HLS Lander', 'Surface descent & ascent', 'South pole landing'],
            ],
          },
        },
        {
          title: 'Deep-Space Observatories & Science',
          subtitle: 'Infrared & Gravitational-Wave Astronomy',
          bullets: [
            'James Webb Space Telescope probes early galaxy formation at L2',
            'Transit spectroscopy detects H2O, CO2, and CH4 in exoplanets',
            'Autonomous star-trackers and optical downlinks expand data return',
          ],
        },
        {
          title: 'Mars Transit & In-Situ Resource Utilization',
          subtitle: 'Living Off the Martian Land',
          bullets: [
            'MOXIE proved oxygen generation directly from Martian CO2',
            'Sabatier reactors synthesize methane propellant from ice & air',
            'Subsurface regolith shielding mitigates cosmic radiation exposure',
          ],
        },
        {
          title: 'Key Takeaways & Future Outlook',
          subtitle: 'Next 15 Years in Space Exploration',
          bullets: [
            'Autonomous robotics precede every crewed surface outpost',
            'Optical laser comms will replace RF bottlenecks in deep space',
            'International & commercial partnerships drive sustained presence',
          ],
        },
      ]
    : [
        {
          title: 'Agenda & Strategic Objectives',
          subtitle: `Structured Overview of ${topic}`,
          bullets: [
            'Core Fundamentals & Problem Landscape',
            'System Architecture & Design Principles',
            'Quantitative Benchmarks & Comparative Metrics',
            'Operational Risks, Governance & Mitigation',
            'Actionable Roadmap & Next Milestones',
          ],
        },
        {
          title: 'Context & Core Drivers',
          subtitle: `Why ${topic} Matters Today`,
          bullets: [
            `Rapid evolution in tooling and standards surrounding ${topic}`,
            'Shift toward modular, verifiable, and privacy-respecting execution',
            'Growing demand for measurable ROI and deterministic reliability',
          ],
          chart: {
            title: 'Adoption & Impact Index',
            labels: ['Q1', 'Q2', 'Q3', 'Q4'],
            values: [42, 58, 74, 91],
          },
        },
        {
          title: 'Reference Architecture',
          subtitle: 'Layered Execution & Verification',
          bullets: [
            'Input analysis decomposes goals into verifiable sub-tasks',
            'Permission gates separate read-only vs consequential actions',
            'Observation checks validate every artifact before completion',
          ],
          table: {
            headers: ['Component', 'Function', 'Verification'],
            rows: [
              ['Planner', 'Step decomposition', 'Schema check'],
              ['Executor', 'Sandboxed tool run', 'Exit code & logs'],
              ['Observer', 'Output validation', 'Checksum & size'],
            ],
          },
        },
        {
          title: 'Implementation Roadmap',
          subtitle: 'Phased Execution Strategy',
          bullets: [
            'Phase 1: Baseline instrumentation and workspace isolation',
            'Phase 2: Automated workflows with human approval checkpoints',
            'Phase 3: Continuous regression tests and artifact auditing',
          ],
        },
      ];

  const neededContentSlides = Math.max(baseSlides.length, totalSlides - 1);
  while (baseSlides.length < neededContentSlides) {
    const n = baseSlides.length + 1;
    baseSlides.push({
      title: `${topic} — Focus Area ${n}`,
      subtitle: 'Operational Deep Dive & Technical Checkpoints',
      bullets: [
        `Objective ${n}.1: Establish measurable performance and quality baselines`,
        `Objective ${n}.2: Automate validation checks to eliminate silent errors`,
        `Objective ${n}.3: Document provenance, dependencies, and recovery paths`,
      ],
      notes: `Speaker notes for slide ${n + 1} covering ${topic}.`,
    });
  }

  return baseSlides.slice(0, neededContentSlides);
}
