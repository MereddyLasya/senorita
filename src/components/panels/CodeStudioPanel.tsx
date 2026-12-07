import React, { useState } from 'react';
import { Code2, Copy, Download, Eye, Play, Check } from 'lucide-react';
import { GeneratedSnippet, InferenceMode } from '../../types/jarvis';

interface CodeStudioPanelProps {
  snippets: GeneratedSnippet[];
  inferenceMode: InferenceMode;
  onGenerateSnippet: (prompt: string, language: 'html' | 'tsx' | 'python') => Promise<void>;
  isGenerating: boolean;
}

export function CodeStudioPanel({
  snippets,
  inferenceMode,
  onGenerateSnippet,
  isGenerating,
}: CodeStudioPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [language, setLanguage] = useState<'html' | 'tsx' | 'python'>('html');
  const [selectedId, setSelectedId] = useState<string>(snippets[0]?.id || '');
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [copied, setCopied] = useState(false);

  const activeSnippet =
    snippets.find((s) => s.id === selectedId) || snippets[0] || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;
    await onGenerateSnippet(prompt.trim(), language);
    setPrompt('');
  };

  const handleCopy = async () => {
    if (!activeSnippet) return;
    await navigator.clipboard.writeText(activeSnippet.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!activeSnippet) return;
    const ext = activeSnippet.language === 'python' ? 'py' : activeSnippet.language;
    const slug = activeSnippet.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const blob = new Blob([activeSnippet.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'module'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const modeLabel =
    inferenceMode === 'ollama_local'
      ? 'Ollama Local LLM'
      : inferenceMode === 'hybrid_gemini'
        ? 'Hybrid Cloud Assist'
        : 'Offline Blueprint Engine';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">App & Code Generator Studio</h2>
          <p className="text-sm text-slate-400">
            Generate functional apps and runnable snippets from descriptive prompts · Active engine: {modeLabel}
          </p>
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#060A12] border border-slate-800 rounded-lg">
            {(['html', 'tsx', 'python'] as const).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-3 py-1 rounded-md text-xs font-medium uppercase transition-colors ${
                  language === lang
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lang === 'html' ? 'Live HTML5 App' : lang === 'tsx' ? 'React TSX' : 'Python 3'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => setPrompt('Build a dark scientific calculator with memory')}
              className="hover:text-cyan-300 transition-colors"
            >
              Try: Calculator
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setPrompt('Create a lap stopwatch timer with dark HUD styling')}
              className="hover:text-cyan-300 transition-colors"
            >
              Stopwatch
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => setPrompt('Build a daily checklist and notes pad')}
              className="hover:text-cyan-300 transition-colors"
            >
              Task Pad
            </button>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the app or utility you want SENORITA to build..."
            className="flex-1 bg-[#060A12] border border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500"
          />
          <button
            type="submit"
            disabled={isGenerating || !prompt.trim()}
            className="px-4 py-2.5 rounded-lg bg-cyan-500 text-slate-950 text-sm font-semibold hover:bg-cyan-400 disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            {isGenerating ? 'Synthesizing...' : 'Build App'}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 bg-[#0B1220] border border-slate-800 rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Generated Modules</h3>
          <div className="divide-y divide-slate-800/80">
            {snippets.map((snip) => (
              <button
                key={snip.id}
                onClick={() => setSelectedId(snip.id)}
                className={`w-full text-left py-3 px-2.5 rounded-lg transition-colors ${
                  activeSnippet?.id === snip.id
                    ? 'bg-cyan-500/10 text-white'
                    : 'text-slate-300 hover:bg-slate-900/60'
                }`}
              >
                <div className="text-sm font-medium truncate">{snip.title}</div>
                <div className="text-xs text-slate-400 mt-0.5 truncate">
                  {snip.language.toUpperCase()} · {snip.engine}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="lg:col-span-8 bg-[#0B1220] border border-slate-800 rounded-xl overflow-hidden flex flex-col">
          {activeSnippet ? (
            <>
              <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white truncate">
                    {activeSnippet.title}
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {activeSnippet.language.toUpperCase()} · {activeSnippet.prompt}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {activeSnippet.language === 'html' && (
                    <div className="flex items-center gap-1 p-0.5 bg-[#060A12] border border-slate-800 rounded-lg">
                      <button
                        onClick={() => setViewMode('preview')}
                        className={`px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 ${
                          viewMode === 'preview'
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Preview
                      </button>
                      <button
                        onClick={() => setViewMode('code')}
                        className={`px-2.5 py-1 rounded text-xs font-medium inline-flex items-center gap-1 ${
                          viewMode === 'code'
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        Code
                      </button>
                    </div>
                  )}

                  <button
                    onClick={handleCopy}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs inline-flex items-center gap-1"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    onClick={handleDownload}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 text-xs inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </button>
                </div>
              </div>

              {activeSnippet.language === 'html' && viewMode === 'preview' ? (
                <iframe
                  title={activeSnippet.title}
                  srcDoc={activeSnippet.code}
                  sandbox="allow-scripts"
                  className="w-full h-[420px] bg-[#070B14] border-0"
                />
              ) : (
                <pre className="p-4 text-xs font-mono text-cyan-100 bg-[#060A12] overflow-auto max-h-[420px] leading-relaxed">
                  <code>{activeSnippet.code}</code>
                </pre>
              )}
            </>
          ) : (
            <div className="p-8 text-center text-sm text-slate-400">
              Enter a prompt above to generate your first application.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
