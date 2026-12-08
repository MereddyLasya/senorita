export interface OfflineCodeResult {
  title: string;
  language: 'html' | 'tsx' | 'python';
  code: string;
}

export function generateOfflineCodeSnippet(
  prompt: string,
  language: 'html' | 'tsx' | 'python'
): OfflineCodeResult {
  const lower = prompt.toLowerCase();

  if (language === 'python') {
    if (lower.includes('expense') || lower.includes('budget') || lower.includes('tracker')) {
      return {
        title: 'Local Encrypted Expense Tracker (Python)',
        language: 'python',
        code: `import json
from datetime import datetime
from pathlib import Path

LEDGER_PATH = Path("local_expenses.json")

def load_entries():
    if not LEDGER_PATH.exists():
        return []
    return json.loads(LEDGER_PATH.read_text(encoding="utf-8"))

def add_expense(category: str, amount: float, note: str = ""):
    entries = load_entries()
    entries.append({
        "timestamp": datetime.now().isoformat(timespec="seconds"),
        "category": category,
        "amount": round(amount, 2),
        "note": note,
    })
    LEDGER_PATH.write_text(json.dumps(entries, indent=2), encoding="utf-8")
    return entries

if __name__ == "__main__":
    add_expense("Hardware", 149.50, "Edge compute enclosure")
    print(f"Total entries: {len(load_entries())}")`,
      };
    }

    return {
      title: 'Offline Automation Utility (Python)',
      language: 'python',
      code: `#!/usr/bin/env python3
"""Offline task runner generated from prompt: ${prompt.replace(/"/g, "'")}"""

from dataclasses import dataclass
from datetime import datetime

@dataclass
class TaskResult:
    name: str
    executed_at: str
    status: str

def run_pipeline(directive: str) -> TaskResult:
    timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{timestamp}] Executing local directive: {directive}")
    return TaskResult(name=directive, executed_at=timestamp, status="completed")

if __name__ == "__main__":
    result = run_pipeline("${prompt.replace(/"/g, "'")}")
    print(result)`,
    };
  }

  if (language === 'tsx') {
    const title = inferTitle(prompt, 'Interactive Spatial Widget');
    return {
      title,
      language: 'tsx',
      code: `import React, { useState } from 'react';

interface Item {
  id: string;
  label: string;
  done: boolean;
}

export default function GeneratedWidget() {
  const [items, setItems] = useState<Item[]>([
    { id: '1', label: 'Initialize local sequence', done: true },
    { id: '2', label: 'Verify offline encryption', done: false },
  ]);
  const [draft, setDraft] = useState('');

  const addItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    setItems((prev) => [...prev, { id: String(Date.now()), label: draft.trim(), done: false }]);
    setDraft('');
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-8 font-sans">
      <div className="max-w-lg mx-auto border border-cyan-500/30 bg-slate-900 rounded-xl p-6 space-y-5">
        <h1 className="text-xl font-semibold text-white">${title}</h1>
        <form onSubmit={addItem} className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add entry..."
            className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
          />
          <button className="px-4 py-2 bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-medium rounded-lg">
            Add
          </button>
        </form>
        <ul className="space-y-2">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800">
              <span className={item.done ? 'line-through text-slate-500' : 'text-slate-200'}>{item.label}</span>
              <button
                onClick={() =>
                  setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, done: !x.done } : x)))
                }
                className="text-xs text-cyan-400 hover:text-cyan-300"
              >
                {item.done ? 'Undo' : 'Complete'}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}`,
    };
  }

  // Interactive HTML5 micro-apps
  if (lower.includes('calc') || lower.includes('converter') || lower.includes('math')) {
    return {
      title: 'Precision Scientific Calculator',
      language: 'html',
      code: buildCalculatorHtml(),
    };
  }

  if (lower.includes('timer') || lower.includes('stopwatch') || lower.includes('clock') || lower.includes('pomodoro')) {
    return {
      title: 'Stopwatch & Interval Timer',
      language: 'html',
      code: buildStopwatchHtml(),
    };
  }

  if (lower.includes('note') || lower.includes('todo') || lower.includes('task') || lower.includes('checklist')) {
    return {
      title: 'Local Scratchpad & Task Pad',
      language: 'html',
      code: buildNotesHtml(inferTitle(prompt, 'Local Task & Notes App')),
    };
  }

  return {
    title: inferTitle(prompt, 'Interactive Command Widget'),
    language: 'html',
    code: buildGenericInteractiveHtml(inferTitle(prompt, 'Interactive Command Widget'), prompt),
  };
}

function inferTitle(prompt: string, fallback: string): string {
  const cleaned = prompt.replace(/^(create|build|generate|make)\s+(a|an|the)?\s*/i, '').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, 48).replace(/\b\w/g, (c) => c.toUpperCase());
}

function buildCalculatorHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #070B14; color: #E2E8F0; font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; }
  .calc { width: 280px; background: #0D1526; border: 1px solid rgba(6,182,212,0.3); border-radius: 14px; padding: 18px; }
  .screen { background: #050810; border: 1px solid #1E293B; border-radius: 8px; padding: 14px; text-align: right; font-size: 28px; font-variant-numeric: tabular-nums; margin-bottom: 14px; overflow: hidden; text-overflow: ellipsis; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  button { padding: 14px 0; border-radius: 8px; border: 1px solid #1E293B; background: #111C33; color: #E2E8F0; font-size: 16px; font-weight: 600; cursor: pointer; }
  button:hover { background: #19294A; }
  button.op { color: #38BDF8; }
  button.eq { background: #0891B2; color: #fff; border-color: #06B6D4; grid-column: span 2; }
</style>
</head>
<body>
  <div class="calc">
    <div id="disp" class="screen">0</div>
    <div class="grid">
      <button onclick="clr()" class="op">C</button>
      <button onclick="back()" class="op">DEL</button>
      <button onclick="ins('%')" class="op">%</button>
      <button onclick="ins('/')" class="op">/</button>
      <button onclick="ins('7')">7</button>
      <button onclick="ins('8')">8</button>
      <button onclick="ins('9')">9</button>
      <button onclick="ins('*')" class="op">*</button>
      <button onclick="ins('4')">4</button>
      <button onclick="ins('5')">5</button>
      <button onclick="ins('6')">6</button>
      <button onclick="ins('-')" class="op">-</button>
      <button onclick="ins('1')">1</button>
      <button onclick="ins('2')">2</button>
      <button onclick="ins('3')">3</button>
      <button onclick="ins('+')" class="op">+</button>
      <button onclick="ins('0')">0</button>
      <button onclick="ins('.')">.</button>
      <button onclick="evalExpr()" class="eq">=</button>
    </div>
  </div>
  <script>
    let expr = '';
    const d = document.getElementById('disp');
    function ins(v) { expr += v; d.textContent = expr || '0'; }
    function clr() { expr = ''; d.textContent = '0'; }
    function back() { expr = expr.slice(0, -1); d.textContent = expr || '0'; }
    function evalExpr() {
      try {
        const sanitized = expr.replace(/[^0-9+\\-*/.%()]/g, '');
        const res = Function('"use strict";return (' + sanitized + ')')();
        expr = String(res);
        d.textContent = expr;
      } catch { d.textContent = 'Error'; expr = ''; }
    }
  </script>
</body>
</html>`;
}

function buildStopwatchHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; background: #070B14; color: #F8FAFC; font-family: system-ui, sans-serif; display: grid; place-items: center; height: 100vh; }
  .box { width: 320px; background: #0D1526; border: 1px solid rgba(6,182,212,0.35); border-radius: 14px; padding: 24px; text-align: center; }
  .readout { font-size: 44px; font-weight: 700; font-variant-numeric: tabular-nums; margin: 16px 0; color: #38BDF8; }
  .row { display: flex; gap: 8px; justify-content: center; margin-bottom: 14px; }
  button { padding: 10px 16px; border-radius: 8px; border: 1px solid #1E293B; background: #0891B2; color: #fff; font-weight: 600; cursor: pointer; }
  button.alt { background: #1E293B; color: #CBD5E1; }
  ul { list-style: none; padding: 0; margin: 0; max-height: 110px; overflow-y: auto; text-align: left; font-size: 13px; color: #94A3B8; }
  li { padding: 4px 0; border-bottom: 1px solid #1E293B; display: flex; justify-content: space-between; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  <div class="box">
    <div style="font-size:12px;letter-spacing:0.08em;color:#94A3B8;">CHRONOMETER</div>
    <div id="t" class="readout">00:00.0</div>
    <div class="row">
      <button id="toggle" onclick="toggle()">Start</button>
      <button class="alt" onclick="lap()">Lap</button>
      <button class="alt" onclick="rst()">Reset</button>
    </div>
    <ul id="laps"></ul>
  </div>
  <script>
    let ms = 0, id = null, count = 0;
    const fmt = (n) => {
      const m = String(Math.floor(n / 60000)).padStart(2,'0');
      const s = String(Math.floor((n % 60000) / 1000)).padStart(2,'0');
      const d = Math.floor((n % 1000) / 100);
      return m + ':' + s + '.' + d;
    };
    function toggle() {
      if (id) { clearInterval(id); id = null; document.getElementById('toggle').textContent = 'Start'; return; }
      document.getElementById('toggle').textContent = 'Pause';
      const start = Date.now() - ms;
      id = setInterval(() => { ms = Date.now() - start; document.getElementById('t').textContent = fmt(ms); }, 100);
    }
    function lap() {
      count++;
      const li = document.createElement('li');
      const s1 = document.createElement('span');
      s1.textContent = 'Lap ' + count;
      const s2 = document.createElement('span');
      s2.textContent = fmt(ms);
      li.append(s1, s2);
      document.getElementById('laps').prepend(li);
    }
    function rst() { clearInterval(id); id = null; ms = 0; count = 0; document.getElementById('t').textContent = '00:00.0'; document.getElementById('laps').textContent = ''; document.getElementById('toggle').textContent = 'Start'; }
  </script>
</body>
</html>`;
}

function buildNotesHtml(title: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; background: #070B14; color: #E2E8F0; font-family: system-ui, sans-serif; padding: 24px; }
  .wrap { max-width: 460px; margin: 0 auto; background: #0D1526; border: 1px solid rgba(6,182,212,0.3); border-radius: 12px; padding: 20px; }
  h2 { margin: 0 0 14px; font-size: 18px; color: #F8FAFC; }
  form { display: flex; gap: 8px; margin-bottom: 14px; }
  input { flex: 1; background: #050810; border: 1px solid #1E293B; border-radius: 8px; padding: 10px 12px; color: #F8FAFC; font-size: 14px; }
  button { background: #0891B2; border: none; color: #fff; border-radius: 8px; padding: 10px 14px; font-weight: 600; cursor: pointer; }
  .item { display: flex; align-items: center; justify-content: space-between; padding: 10px; border-bottom: 1px solid #1E293B; font-size: 14px; }
  .done { text-decoration: line-through; color: #64748B; }
</style>
</head>
<body>
  <div class="wrap">
    <h2>${title}</h2>
    <form onsubmit="add(event)">
      <input id="inp" placeholder="Write task or note..." />
      <button type="submit">Add</button>
    </form>
    <div id="list"></div>
  </div>
  <script>
    const items = ['Review daily milestones', 'Verify local backup'];
    function render() {
      const root = document.getElementById('list');
      root.textContent = '';
      items.forEach((txt, i) => {
        const div = document.createElement('div');
        div.className = 'item';
        const span = document.createElement('span');
        span.textContent = txt;
        const btn = document.createElement('button');
        btn.style.cssText = 'background:#1E293B;padding:4px 10px;font-size:12px';
        btn.textContent = 'Remove';
        btn.onclick = () => rem(i);
        div.append(span, btn);
        root.appendChild(div);
      });
    }
    function add(e) { e.preventDefault(); const v = document.getElementById('inp'); if (!v.value.trim()) return; items.unshift(v.value.trim()); v.value = ''; render(); }
    function rem(i) { items.splice(i, 1); render(); }
    render();
  </script>
</body>
</html>`;
}

function buildGenericInteractiveHtml(title: string, prompt: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body { margin: 0; background: #070B14; color: #E2E8F0; font-family: system-ui, sans-serif; display: grid; place-items: center; min-height: 100vh; padding: 20px; }
  .card { width: 100%; max-width: 440px; background: #0D1526; border: 1px solid rgba(6,182,212,0.3); border-radius: 14px; padding: 22px; }
  h2 { margin: 0 0 8px; font-size: 18px; color: #F8FAFC; }
  p { margin: 0 0 16px; font-size: 13px; color: #94A3B8; line-height: 1.5; }
  .metric { display: flex; justify-content: space-between; align-items: center; background: #050810; border: 1px solid #1E293B; border-radius: 10px; padding: 14px; margin-bottom: 14px; }
  .val { font-size: 26px; font-weight: 700; color: #38BDF8; font-variant-numeric: tabular-nums; }
  .actions { display: flex; gap: 8px; }
  button { flex: 1; padding: 10px; border-radius: 8px; border: none; background: #0891B2; color: #fff; font-weight: 600; cursor: pointer; }
  button.sec { background: #1E293B; color: #CBD5E1; }
</style>
</head>
<body>
  <div class="card">
    <h2>${title}</h2>
    <p>Prompt specification: ${prompt.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
    <div class="metric">
      <span>Active Counter</span>
      <span id="val" class="val">1</span>
    </div>
    <div class="actions">
      <button onclick="step(1)">Increment</button>
      <button class="sec" onclick="step(-1)">Decrement</button>
      <button class="sec" onclick="resetVal()">Reset</button>
    </div>
  </div>
  <script>
    let count = 1;
    function step(n) { count += n; document.getElementById('val').textContent = count; }
    function resetVal() { count = 1; document.getElementById('val').textContent = count; }
  </script>
</body>
</html>`;
}
