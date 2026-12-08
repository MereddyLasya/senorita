# Security Summary

**Reviewed Files**: 46
**Issues Resolved**: 7

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated API & Shared Workspace | `server.ts` | 375 | Workspace, memory, browser, research, and execution routes were accessible without user identity or tenant separation. | High | Fixed | Added `scrypt` authentication with first-run admin bootstrap, Bearer session validation (`requireAuth`), per-user `user_id` SQLite scoping, and isolated `workspace/users/<userId>/` directories. |
| Missing CSRF & Opaque-Origin Checks | `server/middleware/security.ts` | 39 | State-changing routes did not verify same-origin headers or session-bound anti-CSRF tokens, allowing cross-origin or sandboxed requests. | High | Fixed | Enforced `enforceCsrfAndOrigin` checking `Origin` vs `Host`, rejecting `Origin: null`, and validating timing-safe `X-Senorita-CSRF` session tokens. |
| Client-Only Permission Gates | `server/services/PermissionService.ts` | 124 | Risky Level 3/4 operations (file deletions, browser clicks/fills, dependency installs, desktop automation) were previously gated only in browser state. | High | Fixed | Implemented server-issued, argument-hashed, single-use approvals (`issueStepApproval` / `revalidateAndConsumeStepApproval`) verified atomically before tool execution. |
| SSRF & Redirect / DNS Bypasses | `server/services/NetworkSecurity.ts` | 114 | URL checks alone did not prevent hostnames resolving to loopback/private/cloud-metadata IPs or open HTTP redirects to internal addresses. | High | Fixed | Added DNS resolution validation blocking private/loopback/link-local/CGNAT/multicast/IPv6-mapped ranges, manual redirect hop revalidation (`safeFetch`), and Playwright route blocking. |
| Same-Origin Generated App Execution | `server/services/PreviewServer.ts` | 14 | Generated app previews ran on the same origin as the main dashboard, creating risk of generated JS calling privileged endpoints. | High | Fixed | Moved previews to a dedicated separate-origin server (`PREVIEW_PORT` `3001`, zero `/api` routes) plus an opaque-origin CSP sandbox route (`sandbox allow-scripts allow-forms; connect-src 'none'`). |
| Inherited Env Secrets in Subprocesses | `server/tools/AppBuilderTool.ts` | — | Generated app compilation and test subprocesses could inherit server process environment secrets if not filtered. | Medium | Fixed | Scrubbed child process environments to minimal `PATH`/`HOME`/`TMPDIR` variables and enforced explicit dependency-install approval checks. |
| Browser Storage Exposure Risk | `src/services/AuthClient.ts` | — | Session credentials must remain inaccessible to injected scripts or persistent cross-session storage. | Medium | Fixed | Stored Bearer and CSRF tokens strictly in runtime JS memory and authenticated file downloads using short-lived HMAC-signed per-user query tickets (`verifyDownloadTicket`). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Filesystem Confinement & Zip-Slip | `server/services/WorkspaceService.ts` | Normalizes relative paths, blocks absolute paths/`../`, checks `fs.realpathSync` against symlink escapes, and confines every user to `workspace/users/<safeUserId>/`. |
| Password & Ticket Cryptography | `server/services/AuthService.ts` | Hashes passwords with per-user 16-byte random salts via `crypto.scryptSync` and verifies passwords, CSRF tokens, and HMAC-SHA256 download/preview tickets using `crypto.timingSafeEqual`. |
| Rate Limiting | `server/middleware/security.ts` | Applies sliding-window per-actor rate limiting on authentication (`30 req/min`) and protected API routes (`180 req/min`). |
| Desktop Companion Isolation | `companion/senorita-companion.mjs` | Runs as a separate opt-in localhost daemon requiring timing-safe `SENORITA_COMPANION_TOKEN` authentication and invoking OS binaries with `shell: false`. |
| Safe Rendering & Static Audit | `src/` & `server/` | Static scan across `src/`, `server/`, `companion/`, and `server.ts` confirmed zero occurrences of `innerHTML`, `dangerouslySetInnerHTML`, `eval(`, `new Function`, `shell: true`, or token writes to `localStorage`. |

---

## PoC Verification

### Unauthenticated Access & Cross-Tenant Data Isolation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Authentication & Tenant Boundary |
| Impact | High |
| Affected File | `server.ts:375` |
| Test Scenario | `GET /api/memory/state` without auth; Operator A attempting to read/delete Admin's workspace files and execution snapshots |

#### How It Was Fixed
All non-public endpoints pass through `protectedChain` (`requireAuth`, `enforceCsrfAndOrigin`, `apiRateLimiter`), and every database query and workspace path resolves strictly under `req.authUser.id`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `GET /api/memory/state` enters `requireAuth` (`server/middleware/security.ts:18`) | Returns HTTP `401` |
| 2 | Self-registration via `POST /api/auth/register` passing `{ role: "admin" }` runs `registerOperatorUser` (`server/services/AuthService.ts:122`) | Client role ignored; forces `role: "operator"` |
| 3 | Operator reads `POST /api/workspace/file/read` targeting Admin's filename (`server/services/WorkspaceService.ts:68`) | Resolves inside `workspace/users/<operatorId>/`; returns file not found (`400`) |

#### Conclusion
**Fix Verified** - Unauthenticated callers receive `401`, privilege escalation on registration is blocked, and users cannot read another tenant's workspace, memory, or task snapshots.

---

### CSRF, Cross-Origin, and Sandboxed Null-Origin Rejection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Origin / Sandboxed API Mutation |
| Impact | High |
| Affected File | `server/middleware/security.ts:39` |
| Test Scenario | `POST /api/workspace/folder` with valid Bearer token but `Origin: null`, mismatched `Origin: https://evil.example`, or missing `X-Senorita-CSRF` |

#### How It Was Fixed
`enforceCsrfAndOrigin` verifies `Origin` host equality against `Host`, explicitly rejects opaque `Origin: null`, and performs a constant-time comparison of `X-Senorita-CSRF` against the session's bound CSRF secret.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request passes `requireAuth` (`server/middleware/security.ts:18`) | Session user attached |
| 2 | `enforceCsrfAndOrigin` checks `req.headers.origin === 'null'` or host mismatch (`server/middleware/security.ts:52-68`) | Returns HTTP `403` |
| 3 | If same-origin passes, `crypto.timingSafeEqual` verifies `x-senorita-csrf` (`server/middleware/security.ts:71-83`) | Rejects missing/forged header with `403` |

#### Conclusion
**Fix Verified** - Even with a stolen or present session header, sandboxed scripts (`Origin: null`), cross-origin pages, and CSRF-less requests cannot mutate server state.

---

### Server-Side Single-Use Permission Revalidation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Direct API Permission Bypass / Approval Replay |
| Impact | High |
| Affected File | `server/services/PermissionService.ts:124` |
| Test Scenario | `POST /api/workspace/file/delete` without `approvalId`, or replaying an already-consumed `approvalId` |

#### How It Was Fixed
Level 3 and 4 actions (`file_delete`, `browser_click`, `browser_fill`, `app_install_deps`, desktop actions) require a database-backed `approvalId` bound to `(userId, toolName, canonicalArgsHash)` and marked `used = 1` atomically on consumption.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `POST /api/workspace/file/delete` calls `revalidateAndConsumeStepApproval` (`server.ts:973`) | Missing token throws `403` |
| 2 | Valid single-use `approvalId` matches user + `args_hash`, executes delete, sets `used = 1` (`server/services/PermissionService.ts:157-190`) | First call succeeds (`200`) |
| 3 | Second call replays same `approvalId` | Blocked with `403` |

#### Conclusion
**Fix Verified** - High-risk endpoints cannot be triggered directly or replayed past a single authorized execution.

---

### DNS-Aware SSRF & Redirect Protection

#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery |
| Impact | High |
| Affected File | `server/services/NetworkSecurity.ts:114` |
| Test Scenario | Targeting `http://127.0.0.1:3000/api/health`, `http://169.254.169.254/latest/meta-data/`, `http://[::ffff:127.0.0.1]/`, `file:///etc/passwd`, or `http://127.0.0.1.nip.io/` via Browser/Research tools |

#### How It Was Fixed
`validateSafePublicUrlAsync` checks scheme (`http`/`https`), blocked internal hostnames, IP ranges (IPv4 private/loopback/CGNAT/link-local/multicast and IPv6 ULA/link-local/mapped), and resolves DNS via `dns.lookup(..., { all: true, verbatim: true })` to inspect every returned address; `safeFetch` also disables auto-redirects and revalidates every redirect `Location`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `/api/tools/browser/action` (`server.ts:706`) -> `runBrowserAction` (`server/tools/BrowserTool.ts`) | Enters URL validator |
| 2 | `validateSafeUrlSyntaxSync` and `validateSafePublicUrlAsync` inspect host & resolved DNS IPs (`server/services/NetworkSecurity.ts:75-146`) | Throws blocked-address error |
| 3 | Route handler returns HTTP `400` (`server.ts:751-758`) without launching navigation | **Blocked Safely** |

#### Conclusion
**Fix Verified** - Direct private IPs, IPv4-mapped IPv6 addresses, local schemes, and wildcard DNS-to-loopback domains are rejected before network connections occur.

---

### Generated App Separate-Origin & Sandboxed Execution

#### Summary
| Field | Value |
|---|---|
| Issue Type | Cross-Site Scripting / Privileged API Exposure in Generated Previews |
| Impact | High |
| Affected File | `server/services/PreviewServer.ts:14` |
| Test Scenario | Serving a generated multi-file app via separate-origin server (port `3001`) and `/sandbox-preview/:token/:slug/` |

#### How It Was Fixed
Generated apps are issued signed capability tokens (`createPreviewToken`), served from an isolated Express instance on `PREVIEW_PORT` (`3001`) with zero `/api/*` routes, and also mounted at `/sandbox-preview/:token/:slug/` with `Content-Security-Policy` enforcing `sandbox allow-scripts allow-forms; connect-src 'none'; object-src 'none'; base-uri 'none'`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `AppBuilderTool` builds/tests generated app and generates `previewUrl` & `separateOriginUrl` | Preview tokens minted (`server/services/AuthService.ts:290`) |
| 2 | Preview server `/p/:token/:slug/` serves app files and rejects `/api/*` (`server/services/PreviewServer.ts:75-89`) | Separate origin, `/api/*` returns `404` |
| 3 | Same-host `/sandbox-preview/:token/:slug/` sets `forceOpaqueSandbox = true` (`server.ts:313`) | `CSP` locks origin to opaque `null` & blocks `connect-src` |

#### Conclusion
**Fix Verified** - Generated JavaScript cannot read Senorita's origin DOM/vault or reach authenticated `/api/*` endpoints.
