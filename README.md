# Senorita Spatial OS — Senorita 2.0 Autonomous Command & Security Edition

Senorita Spatial OS preserves its 3D holographic command interface, hand-gesture and voice interaction, and AES-GCM-256 encrypted local vault while upgrading the execution engine into **Senorita 2.0**: a multi-agent, isolated, security-hardened local-first autonomous operating assistant.

## Multi-Agent & Autonomous Architecture

- **Orchestration Core (`src/agent/`)**:
  - `AgentCore` & `TaskPlanner`: Analyzes natural-language or voice directives via local Ollama or deterministic offline planning and assigns specialized domain agents.
  - **8 Specialized Agents (`src/agent/agents/`)**:
    - `ResearchAgent`: Verified multi-source web research separating retrieved content from search snippets and unreachable URLs.
    - `CodingAgent`: Multi-stack application synthesis (`react-ts`, `node-express`, `python`, `web-ts`), dependency installation (approval-gated), real compilation/runtime/HTTP testing, and iterative error repair.
    - `BrowserAgent`: Persistent Playwright Chromium automation protected by DNS-aware SSRF filtering.
    - `DocumentAgent`: Multi-page PDF (`pdfkit`), OOXML DOCX (`docx`), Markdown, TXT, and PowerPoint (`pptxgenjs`) deck generation.
    - `DataAnalysisAgent`: Formula-driven Excel workbooks (`exceljs`) and structured CSV exports.
    - `FileAgent`: User-isolated workspace file management, organization, search, and Zip-Slip-safe archive extraction.
    - `ComputerAgent`: Host capability inspection plus explicit opt-in Desktop Companion delegation for real OS GUI automation.
    - `SecurityAgent`: Pre-flight inspection of every plan step for traversal, unsafe URLs, secret exposure, and risk escalation before execution.
  - **Resilient Execution (`TaskExecutor`)**: Enforces per-step bounded timeouts (`45s`), bounded retries/recovery (`ObservationEngine` & `RecoveryEngine`), deterministic idempotency keys, live task cancellation (`POST /api/execution/cancel`), child-process termination (`ProcessRegistry`), and resumable SQLite snapshots (`POST /api/execution/snapshot`, `GET /api/execution/resumable`).

## Security Hardening

- **Authentication, Sessions & Tenant Isolation (`server/services/AuthService.ts`, `server/middleware/security.ts`)**:
  - First-run admin setup claim (`POST /api/auth/setup`, locked with HTTP `409` after completion), least-privilege operator registration (`POST /api/auth/register`), `scrypt` password hashing, and in-memory session Bearer + CSRF tokens (`X-Senorita-CSRF`).
  - Origin and `Origin: null` enforcement on state-changing routes plus per-actor sliding-window rate limiting.
  - Strict `user_id` scoping across SQLite tables (`memories`, `task_runs`, `audit_logs`, `artifacts`, `task_executions`, `step_approvals`, `user_settings`) and isolated per-user filesystem workspaces (`workspace/users/<userId>/`).
  - Short-lived HMAC-signed per-user download tickets (`?ticket=...`) and preview capability tokens.
- **Server-Side Permission Revalidation (`server/services/PermissionService.ts`)**:
  - Level 3 (external clicks/form fills, package installs, desktop GUI actions) and Level 4 (deletions, unrestricted GUI actions) require single-use argument-bound server approvals (`POST /api/permissions/approve`) consumed immediately before execution.
- **DNS-Aware SSRF Protection (`server/services/NetworkSecurity.ts`)**:
  - Validates URL syntax, resolves DNS records via `dns.lookup(..., { all: true, verbatim: true })`, blocks loopback, RFC1918 private, link-local / cloud metadata (`169.254.169.254`), CGNAT, multicast, and IPv4-mapped IPv6 targets, and manually revalidates every HTTP redirect hop (`safeFetch`) as well as Playwright browser routes.
- **Dual-Layer Generated App Isolation (`server/services/PreviewServer.ts`)**:
  - Serves generated app previews on a dedicated separate origin (`http://127.0.0.1:3001/p/:token/:slug/`, configurable via `PREVIEW_PORT`) containing zero `/api/*` endpoints, and also provides an opaque `null`-origin CSP sandbox route (`/sandbox-preview/:token/:slug/` with `sandbox allow-scripts allow-forms; connect-src 'none'; object-src 'none'; base-uri 'none'`).
  - Child build/test subprocesses run with a scrubbed environment (`cleanChildEnv`) without server secrets.

## Standalone Desktop Companion (`companion/`)

Browser automation runs headlessly in Playwright, whereas real desktop OS interaction (mouse, keyboard, window focus, app launching, desktop screenshots) requires explicitly starting the paired localhost daemon:

```bash
cd companion
npm install
export SENORITA_COMPANION_TOKEN="your-shared-secret"
npm start   # Listens on 127.0.0.1:47291
```

Configure the matching `SENORITA_COMPANION_TOKEN` (and optional `SENORITA_COMPANION_URL`) in the main Senorita server environment (`.env` / runtime secrets) to enable desktop companion control.

## Local-First AI (Zero Paid API Keys Required)

Senorita operates out of the box without paid cloud API keys. To enable local LLM planning and synthesis via Ollama:

```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama serve
ollama pull llama3.2
```

## Development, Testing, and Production

```bash
npm install
npx playwright install chromium
npm run dev        # Starts Express + Vite on port 3000 and preview server on port 3001
npm run lint       # TypeScript type-check (tsc --noEmit)
npm test           # Runs acceptance, security, multi-stack build, and autonomy test suites
npm run build      # Builds production frontend bundle into dist/
NODE_ENV=production npm start
```
