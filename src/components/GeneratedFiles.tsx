import React from 'react';
import { CheckCircle2, Download, ExternalLink, FileText, ShieldCheck } from 'lucide-react';
import { GeneratedFileItem } from '../types/agent';
import { downloadAuthenticatedUrl } from '../services/WorkspaceService';

interface GeneratedFilesProps {
  files: GeneratedFileItem[];
  onPreviewApp?: (previewUrl: string, title: string, separateOriginUrl?: string) => void;
}

export function GeneratedFiles({ files, onPreviewApp }: GeneratedFilesProps) {
  if (files.length === 0) {
    return (
      <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 text-xs text-slate-400">
        Generated PDFs, DOCX documents, XLSX spreadsheets, PPTX presentations, ZIP app packages, and browser screenshots will appear here for download.
      </div>
    );
  }

  return (
    <div className="bg-[#0B1220] border border-slate-800 rounded-xl p-5 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-white">Generated &amp; Verified Output Files</h3>
        <span className="text-xs text-slate-400 font-mono tabular-nums">{files.length} file(s)</span>
      </div>

      <div className="divide-y divide-slate-800/80">
        {files.map((file) => {
          const hasTicket = file.downloadUrl.includes('ticket=');
          return (
            <div key={file.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <FileText className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-white truncate">{file.name}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[11px] font-mono text-cyan-300">
                      {file.format}
                    </span>
                    {file.validated && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        Verified
                      </span>
                    )}
                    {file.compilePassed && file.runtimeTestPassed && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-cyan-300 font-mono">
                        <ShieldCheck className="w-3 h-3" />
                        Compile + Runtime Tested
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {file.validationNote}
                    {file.engineUsed ? ` · ${file.engineUsed}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {file.separateOriginUrl && (
                  <a
                    href={file.separateOriginUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-xs font-medium inline-flex items-center gap-1.5"
                    title="Opens on dedicated preview origin server (port 3001)"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Separate Origin
                  </a>
                )}
                {file.previewUrl && (
                  <button
                    type="button"
                    onClick={() => onPreviewApp?.(file.previewUrl!, file.name, file.separateOriginUrl)}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-500/25 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Sandboxed Preview
                  </button>
                )}
                {hasTicket ? (
                  <a
                    href={file.downloadUrl}
                    download={file.name}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      void downloadAuthenticatedUrl(file.downloadUrl, file.name);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
