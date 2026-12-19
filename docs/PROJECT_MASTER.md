# TestPilot AI: Project Master

The single reference for the project's goal, architecture decisions and phase progress. Update it at the end of every phase.

## Objective

TestPilot AI is an AI-powered automated software sanity testing platform. It will:

1. Connect to GitHub repositories.
2. Analyze source code and project structure.
3. Read product documentation (PDF, TXT, Markdown).
4. Generate test cases using Google Gemini.
5. Execute approved browser tests using Playwright.
6. Display PASS/FAIL results.
7. Generate downloadable testing reports.

## Architecture decisions

| Decision | Reason |
| -------- | ------ |
| Monorepo with `client/` and `server/`, each with its own `package.json` | Keeps frontend and backend dependencies separate; the root only holds orchestration scripts. |
| React + Vite, JavaScript (no TypeScript) | Project requirement. |
| Tailwind CSS v4 through `@tailwindcss/vite` | The current official setup: no `tailwind.config.js` or PostCSS config is needed, and `@import 'tailwindcss'` in `index.css` is the whole configuration. |
| Express 5 with ES Modules | Express 5 forwards errors from async handlers to the error middleware automatically. |
| `app.js` (app setup) separate from `server.js` (listening) | The app can be imported by API tests later without opening a port. |
| All config read through `server/src/config/env.js` | One place for defaults; the rest of the code never reads `process.env` directly. |
| CORS limited to `CLIENT_URL` | Only the TestPilot frontend can call the API from a browser. |
| Secrets only in `server/.env` | API keys never reach the browser bundle. Only `VITE_`-prefixed variables are exposed to React. |
| `node --watch` for backend dev reloads | Built into Node, so nodemon is not needed. |
| Centralized error handler with `{ success, message }` | Every error response has the same shape; 5xx details are hidden from clients. |
| Design tokens in `client/src/index.css` (`@theme`) | One place for the navy surfaces, electric-blue accent, chart colors, shadows and animations; they become Tailwind utilities such as `bg-navy-850`. |
| Demo data isolated in `client/src/data/demoData.js` | UI components receive data through props, so replacing demo data with API responses only touches the pages that import it. Every screen showing it carries a "Demo data" badge or notice. |
| Analytics as pure functions in `utils/analytics.js` | Dashboard totals, trends and period comparisons work on any run list, demo or real. |
| Routes lazy-loaded (`React.lazy` + `Suspense`) | Recharts (about 120 KB gzipped) loads only with the dashboard. |
| SQLite via better-sqlite3 in `server/data/` | Embedded, zero setup, synchronous transactions; versioned migrations with `PRAGMA user_version`. Kept out of Git. |
| GitHub REST API through `safeHttp` (no git clone) | Reading metadata and file names needs no code on disk, so nothing from the repository can execute. |
| All outgoing HTTP through `utils/safeHttp.js` | One place enforces SSRF rules, redirects, timeouts and size limits. |
| Uploads in memory (multer), validated before writing | Invalid files never touch disk; the write is all-or-nothing. |
| Gemini only on the backend via `@google/genai` | The key never reaches the browser; the server controls prompts, limits, validation and storage. |
| AI output = untrusted data validated with Zod | Generated test cases are suggestions, stored as PENDING; nothing is evaluated or executed. |
| Tests mock Gemini at the SDK's `fetch` layer | The real SDK code path (request building, error classes) is tested without paid calls. |
| Status shown as color + icon + text | No status relies on color alone (accessibility). Passed/failed chart colors were checked with a color-blind validator; red/green alone is not separable for deuteranopia, so the chart always has a legend, fixed stacking order and a table view. |

## Phases

| Phase | Scope | Status |
| ----- | ----- | ------ |
| 1 | Project initialization: structure, React/Vite/Tailwind frontend, Express backend, health API, root scripts, docs | **Done** (2026-12-17) |
| 2 | Professional dashboard UI: layout, navigation, all pages with clearly labelled demo data, New Project form validation | **Done** (2026-12-17) |
| 3 | Real project creation (SQLite), GitHub repository verification and analysis, SSRF protection, document uploads with text extraction, project details page | **Done** (2026-12-18) |
| 4 | Gemini integration, controlled project context, AI test case generation with validation, test case review (edit/approve/reject) | **Done** (2026-12-18) |
| 5+ | Playwright execution of approved test cases, real results, PDF reports | Not started; awaiting approval |

### Phase 1 deliverables

- Folder structure for `client/`, `server/` and `docs/`.
- Placeholder home page with the title, subtitle and a live backend connection status.
- `GET /api/health` returning `{ "success": true, "message": "TestPilot AI backend is running" }`.
- JSON middleware, CORS, 404 handler and centralized error handling.
- `npm run dev` runs both apps together; `dev:server` and `dev:client` run them separately.
- `server/.env.example`, `client/.env.example` and a `.gitignore` that excludes `.env` files.
- README with setup and run instructions.

### Phase 2 deliverables

Frontend only; the backend was not changed.

**Routes:**

| Route | Page | Notes |
| ----- | ---- | ----- |
| `/` | Dashboard | Four stat cards with 30-day trend arrows, passed/failed chart (7/30/90 days, chart or table view), recent activity, recent projects |
| `/projects` | Projects | Search, status filter, grid/list toggle, empty state, details dialog |
| `/projects/new` | New Project | Validated form plus drag-and-drop documentation picker (PDF/TXT/MD, 10 MB, max 5, no duplicates). A valid submit shows a confirmation that states nothing was saved |
| `/test-cases` | Test Cases | Summary cards, search, filters by project/category/priority/status, table, details dialog |
| `/test-runs` | Test Runs | Search, project/status filters, paginated history, details dialog |
| `/reports` | Reports | Report list with pass percentage; Download is disabled until report generation exists |
| `/settings` | Settings | General (not saved yet), Appearance (dark theme, working sidebar toggle), app info, integration status |
| `/help` | Help & Documentation | Product overview, project creation, testing pipeline, reports, FAQ |
| `*` | 404 | Shows the unknown path with links back |

**Layout:** a collapsible sidebar (remembered in `localStorage`; icon rail by default below 1280px) and a slide-in drawer below 768px. The sticky header has a visual-only search, the live backend status pill, notifications and a profile menu.

**Phase 1 functionality kept:** `BackendStatus` still calls `GET /api/health` through the shared Axios instance. The call now lives in `hooks/useBackendHealth.js`, which re-checks every 30 s. The status shows in the header on every page and on the Settings page with a "check again" button.

**Honest placeholders (by design):**
- No AI, GitHub or Playwright calls exist.
- Integrations show "Not connected" / "Not configured".
- The New Project form does not save or upload anything.
- Report downloads are disabled.
- Header search, notifications, profile and sign-in are placeholders.

**Client structure added:**

```
client/src/
├── components/
│   ├── ui/          Button, Card, DataTable, DemoBadge, EmptyState, FilterSelect, FormField,
│   │                LoadingState, Modal, PageHeader, PriorityBadge, SearchInput,
│   │                SegmentedControl, StatCard, StatusBadge
│   ├── layout/      Sidebar, Header, Logo, navigation.js
│   ├── dashboard/   TestTrendsChart, RecentActivity, RecentProjects
│   ├── projects/    ProjectCard, ProjectDetailsModal, FileDropzone, ProjectMeta
│   └── BackendStatus.jsx
├── context/         SidebarContext (collapsed + mobile drawer state)
├── data/            demoData.js (all sample data)
├── hooks/           useBackendHealth, useClickOutside, useDocumentTitle
├── pages/           one file per route
└── utils/           analytics, constants, format, validation
```

**Verification (2026-12-17):**
- `npm run build` passes with no warnings.
- A headless-browser check passed all 51 cases:
  - every route at desktop (1440px), tablet (820px) and mobile (390px), with no horizontal overflow and no console errors or warnings;
  - mobile drawer, sidebar collapse persistence, chart ranges and table view;
  - form validation, file acceptance/rejection/removal, modals with Escape, disabled downloads, empty states;
  - backend status "API online".

**Replacing demo data later:** each page imports from `data/demoData.js`. Swap that import for a service call (in `services/`) that returns the same shapes: `demoProjects`, `demoTestRuns`, `demoTestCases`, `demoReports`, `demoActivity`.

### Phase 3 deliverables

Real project creation, GitHub repository integration and document uploads. AI, test execution and reports are still not implemented.

**Database (SQLite, `server/data/testpilot.db`):**
- Created automatically at startup, using WAL mode with foreign keys on.
- Schema migrations are versioned with `PRAGMA user_version`. An existing database is never dropped or replaced.

| Table | Purpose |
| ----- | ------- |
| `projects` | Name, GitHub URL, owner, repository name, application URL, description, default branch, visibility, repository status, documentation count, timestamps. Unique index on the repository (case-insensitive) blocks duplicates. |
| `repository_analyses` | One row per project: repository metadata, languages, root entries, relevant source file paths, file/folder counts, analysis status and error message. |
| `documents` | Document metadata: original name, random stored name (never returned by the API), MIME type, size, text extraction status. |
| `document_texts` | Extracted text (up to 200,000 characters) kept for a later phase. It is **not** sent to Gemini. |

Deleting a project cascades to its analysis, documents and texts, and its upload folder is removed.

**API:**
- Endpoints: `POST/GET /api/projects`, `GET/DELETE /api/projects/:id`, `POST/GET /api/projects/:id/documents`, `DELETE /api/projects/:id/documents/:documentId`, `POST /api/github/verify`, `GET /api/github/status`.
- Validation uses zod; all field errors are returned together as `errors[{ field, message }]`.
- Status codes are meaningful (400/404/409/413/429/502/504), and responses never include stack traces or paths.

**GitHub integration (`services/github.service.js`, `services/repositoryAnalysis.service.js`):**
- Calls the GitHub REST API for repository metadata, root contents, the recursive git tree and languages.
- From the tree, it keeps relevant source file paths (up to 500) and skips dependency and build folders.
- No repository code is downloaded, installed, built or executed.
- Analysis is `completed`, `empty` or `partial`. If an optional call fails, the project is still saved and the reason is stored.
- Errors handled: invalid URL, not found or private without access, bad token, rate limit (429), timeout, network failure and invalid responses (GitHub responses are validated with zod).
- The token is only read on the server.

**SSRF protection (`utils/networkSafety.js`, `utils/safeHttp.js`):**

| Requirement | Implementation | Tested |
| ----------- | -------------- | ------ |
| http(s) only; github.com only for repository URLs | URL parsing rules; repository URLs must be `https://github.com/owner/repo`; outgoing API calls are pinned to the configured GitHub API host | Yes |
| Block localhost, private, loopback, link-local, reserved and metadata addresses | `net.BlockList` with IPv4/IPv6 ranges; IPv4-mapped, IPv4-compatible and NAT64 addresses unwrapped; internal hostnames (`localhost`, `.local`, `.internal`, single-label) refused | Yes |
| Resolve DNS and validate the resulting IPs | All addresses from `dns.lookup` must be public | Yes |
| DNS rebinding | The validated IP is the one connected to (guarded `lookup` in `http.request`) | Yes |
| Revalidate redirects | Manual redirects (max 3), each re-validated; Authorization and Cookie dropped on cross-host redirects | Yes |
| Timeouts and size limits | Total deadline and maximum bytes per response | Yes |
| Application URL stored, not visited | DNS-checked at creation, never fetched | Yes |

Limitation: the application URL's DNS answer can change after creation. The future phase that visits it must validate it again at visit time, using `safeHttp` or an equivalent guard in Playwright.

**Document uploads (`services/document.service.js`, `services/textExtraction.service.js`):**
- Formats and limits: PDF, TXT and MD; 10 MB per file; 5 per project, enforced in a transaction.
- Content checks: PDFs need the `%PDF-` signature; TXT and MD must be valid UTF-8 without binary content, so executables and archives are rejected.
- Uploads are all-or-nothing, and duplicate names in a project are rejected.
- Storage: random file names, written exclusively with mode 600 under `server/data/uploads/project-<id>/`, with path checks against traversal.
- Text extraction: unpdf with eval disabled, 300 pages, 30 s and 200,000 characters at most.

**Frontend:**
- New Project form is connected to the API:
  - the repository is checked on blur;
  - server field errors are mapped to the right fields;
  - double submits are blocked;
  - document upload progress is shown;
  - after creation it navigates to `/projects/:id`.
- Projects page uses real data, with loading, error/retry, empty and no-match states, search, a repository-status filter and a grid/list toggle.
- New Project details page (`/projects/:id`):
  - repository metadata, languages, root folder and relevant source files;
  - the application URL, marked as not visited;
  - document list with extraction status, delete and upload (with progress);
  - project delete with confirmation, and a not-found state.
- Dashboard "Total Projects" and "Recent Projects" are real; the other cards remain labelled demo.
- Settings shows the real GitHub status: token configured or public access, plus requests remaining.
- Help is updated.
- Services: `project.service.js`, `document.service.js`, `github.service.js`, `apiErrors.js`; hook: `useProjects.js`.
- Removed: `ProjectDetailsModal.jsx`, which the details page replaces.

**Verification (2026-12-18):**
- `npm test --prefix server`: 50 tests, 50 passed (network safety, safe HTTP client, all endpoints, upload rules, persistence across a real server restart). Some tests call the real GitHub API.
- `npm run build:client` passes.
- A headless-browser check against the running app passed all cases:
  - empty states and client validation, including the localhost application URL;
  - repository check on blur, and creating a real project (`octocat/Hello-World`) with 2 documents;
  - details page, refresh persistence, document delete and re-upload, duplicate file name;
  - duplicate project (409 shown on the form);
  - search, status filter, list view, the partial-analysis warning;
  - project delete with banner; Settings GitHub status;
  - all main routes plus the details and not-found pages at 1440/820/390 px with no horizontal overflow.
- The only console messages were the expected 404/409 responses.

**Still demo / not implemented:** test cases, test runs, reports, dashboard charts and activity, Gemini, Playwright, PDF reports, authentication.

### Phase 4 deliverables

Google Gemini integration with AI test case generation and human review. Playwright execution, browser automation and PDF reports are **not** implemented.

**Gemini (`services/gemini.service.js`):**
- SDK and setup: official `@google/genai` SDK (v3.11). The client is created per request with the key from `GEMINI_API_KEY` and `retryOptions.attempts = 1`, so the service, not the SDK, decides on retries.
- Model: `GEMINI_MODEL`, default `gemini-3.5-flash-lite`. Google lists it as stable with structured-output support, and a real request succeeded on 2026-12-18. `GEMINI_TIMEOUT_MS` defaults to 120000.
- Requests: structured output (`responseMimeType: application/json` plus `responseJsonSchema`), `maxOutputTokens` 32768, temperature 0.3, one candidate, and no tools or URL access.
- Hard timeout through an AbortController and a deadline race; a response cap of 200,000 characters.
- Error mapping:
  - missing key → 503 `GEMINI_NOT_CONFIGURED`
  - 429 → 429 `GEMINI_RATE_LIMITED`
  - 401/403, or 400 `API_KEY_INVALID` → `GEMINI_AUTH_FAILED`
  - 404 → `GEMINI_MODEL_NOT_FOUND`
  - other 400 → `GEMINI_BAD_REQUEST`
  - 5xx → `GEMINI_UNAVAILABLE`
  - network → `GEMINI_UNREACHABLE`
  - timeout → 504 `GEMINI_TIMEOUT`
  - safety block → `GEMINI_BLOCKED`
- Provider messages are never returned. Logs contain only the HTTP status and model.
- Lesson from the real smoke test: Gemini rejects response schemas with many `maxLength`/`maxItems`/`minimum` constraints ("too many states for serving"). The schema sent to Gemini therefore fixes only shape, field names and enums; all limits are enforced by Zod on the server, and a regression test guards this.

**Context preparation (`services/projectContext.service.js`):**
- Sources: only Phase 3 data — project fields, repository metadata, languages (top 10 as percentages), root entries (100), relevant source file paths (300), and the extracted text of completed or truncated documents.
- Document handling:
  - text is cleaned, and paragraphs repeated across documents are removed;
  - documents whose names suggest requirements or specs come first;
  - a 60,000-character budget is shared fairly (small documents in full) and cut at paragraph or sentence boundaries;
  - each document gets a reference (`DOC-1`) and keeps its file name.
- The titles of existing test cases (up to 100) are included, to avoid duplicates.
- Returns the context for Gemini, a summary without document text (used by `/analyze` and stored on the generation), and the set of known sources used to check references.

**Generation (`services/testGeneration.service.js`):**
- Prompt: a fixed system instruction (security rules and test rules). The user message holds the task parameters (trusted), then the context as JSON inside `<untrusted_project_context>` tags. Tags inside the data are neutralized.
- Validation (`validators/testCase.schemas.js`):
  - Each item must be a strict object (unexpected fields are rejected).
  - Categories: `FUNCTIONAL UI FORM_VALIDATION NEGATIVE NAVIGATION ERROR_HANDLING SECURITY`, limited to the categories requested.
  - Priorities: `HIGH MEDIUM LOW`. Enum values are matched case-insensitively.
  - Lengths: title 3-150; description and expected result 1-1000; preconditions ≤1000.
  - Lists: 1-15 steps of ≤500 characters; ≤10 references; ≤10 assumptions; confidence 0-1.
  - Code, script, selector and shell-command patterns are rejected in every text field.
  - Envelope: at most 30 items, and no extra top-level fields.
- Repair: if the JSON is malformed or any item is invalid, one more request includes the list of problems. If it is still invalid, only valid items are saved (invalid ones are counted as discarded); with no valid items, the result is 502 `AI_INVALID_OUTPUT` and nothing is saved.
- Normalization:
  - whitespace and control characters are cleaned, and step numbering is stripped;
  - source references that do not match the context are dropped, with a note in assumptions;
  - with no supporting source left, confidence is capped at 0.4 and the assumption is stated.
- Duplicates: normalized titles are compared within the answer and against the project's existing test cases.
- Concurrency: one generation per project, through an in-process lock plus a check for a `running` row (409 `GENERATION_IN_PROGRESS`). Generations still `running` at startup are marked failed ("Interrupted").

**Database (migration version 2, existing data kept):**

| Table | Purpose |
| ----- | ------- |
| `test_generations` | Project, model name, status (`running`/`completed`/`failed`), requested, generated, discarded and duplicate counts, categories, context summary (JSON, no document text), Gemini's notes, safe error message, timestamps |
| `test_cases` | Project, generation (`ON DELETE SET NULL`), title, description, category, priority, preconditions, `test_steps_json`, expected result, `source_references_json`, `assumptions_json`, confidence (0-1), `review_status` (`PENDING`/`APPROVED`/`REJECTED`, default `PENDING`), `edited_at`, timestamps. CHECK constraints on enums and confidence. |
| `test_case_review_history` | Test case, action (`APPROVE`/`REJECT`/`EDIT`), previous status, new status, `changed_at` |

Indexes: generations by project and by status; test cases by project and status, and by generation; history by test case. Every table cascades on project delete. Generated test cases are saved in one transaction with the generation update. Review changes use a conditional UPDATE, with history in the same transaction.

**Review (`services/testCase.service.js`):**
- Transitions: approve from PENDING/REJECTED; reject from PENDING/APPROVED; otherwise 409.
- Editing validates with the same rules as AI output and resets the status to PENDING, recording an EDIT entry.
- An optional `projectId` in edit, approve and reject requests must match, or the request returns 404 (cross-project guard).

**API endpoints:**
- Project-scoped: `POST /api/projects/:id/analyze`, `POST /api/projects/:id/test-cases/generate`, `GET /api/projects/:id/test-cases`, `GET /api/projects/:id/test-generations`.
- Test cases: `GET /api/test-cases` (filters: project, category, priority, status, search, generation), `GET /api/test-cases/counts`, `GET/PATCH /api/test-cases/:testCaseId`, `POST /api/test-cases/:testCaseId/approve|reject`.
- Generations: `GET /api/test-generations/:generationId`.
- Gemini: `GET /api/gemini/status`, `POST /api/gemini/test` (model lookup, throttled).

**Frontend:**
- **Test Cases page** (real data; the demo test cases were removed from `demoData.js`):
  - stat cards and filters by project, category, priority and review status, plus search;
  - loading, error, empty and no-match states;
  - a details dialog (`components/testCases/TestCaseDetailsModal.jsx`) with steps, sources, assumptions, confidence and review history, plus edit, approve and reject.
- **Generate Test Cases page** (`/test-cases/generate`):
  - project selection and the context summary with warnings;
  - count (1-30) and category selection;
  - a clear message when Gemini is not configured;
  - an honest waiting state with elapsed time;
  - results with Gemini's notes and quick approve/reject.
- **Project details:** a Generate Test Cases button and real test case counts.
- **Dashboard:** real "AI test case review" counts (total, pending, approved, rejected). Test run cards, the chart and activity remain labelled demo.
- **Settings:** Gemini status (key configured or not, model, never the key) and a **Test connection** button.
- **Help:** Gemini setup and the AI FAQ.

**Verification (2026-12-18):**
- `npm test --prefix server`: **79 tests, 79 passed**, of which 29 are new Phase 4 tests with Gemini mocked at the HTTP layer. An earlier run in the same session had 6 GitHub-dependent tests fail with HTTP 429 (GitHub's hourly limit); after the reset all passed.
- `npm run build:client` passes.
- Headless-browser check against the real backend with mocked Gemini — 59 checks passed after one fix (a Settings connection-test bug):
  - empty state; Settings status and connection test;
  - generate from project details: context summary, count validation, waiting state, results and notes;
  - quick approve/reject; details dialog; approve, edit (back to pending) and history; server rejection of code in steps;
  - filters and search; dashboard and project counts; duplicate-skipping on regeneration; double-click protection;
  - 9 routes at 1440/820/390 px with no horizontal overflow.

  The only console messages were the expected 400 responses.
- **Real Gemini smoke test** (separate from the automated tests; sample project in a temporary data folder; key from `server/.env`):
  - The model lookup succeeded ("Gemini 3.5 Flash Lite").
  - The first generation attempt failed with HTTP 400 because the schema was too complex. After the schema fix, a generation of 3 requested test cases completed in about 2 s: 2 were saved, both citing `DOC-1 (requirements.md)`, and Gemini's notes explained why there were only 2.
  - An injected "ignore all previous instructions" line in the document was not followed.

**Still demo / not implemented:** test runs, reports, dashboard run statistics, chart and activity; Playwright execution; PDF reports; authentication.

### Phase 4.1: demo project, module and test data (2026-12-18)

**Changes:**
- **Database migration 3** (additive; existing rows get empty values):
  - `test_cases.module`: functional area, up to 80 characters.
  - `test_cases.test_data`: input values, up to 1000 characters.
  - A backup was taken before migrating: `server/data/testpilot.backup-before-v3.db` (gitignored).
- **Gemini output** includes `module` and `test_data`.
  - `test_data` is the only field allowed to hold literal hostile input strings (for example a script tag for a security input test). It is plain text, always rendered escaped and never executed.
  - All other fields keep the code check.
- **Prompt** asks for exactly the requested number of test cases when the context supports it, covering positive, negative, boundary value and input validation cases.
- **New endpoint** `GET /api/projects/:id/documents/:documentId/text`: read-only extracted text. Project details has a View button for it.
- **UI:**
  - Module and test data in the details dialog and edit form.
  - Module in the table and in search.
- **`npm run demo:create --prefix server`** creates the demo project through the API (see README).

**Verification (real data, `server/data/testpilot.db`):**
- **Project:** project #2, "Demo E-Commerce Website Testing", repository connected.
- **Requirements:** `demo-ecommerce-requirements.md` holds 16 requirements (7,870 characters).
- **Gemini:** one generation with gemini-3.5-flash-lite, about 17 s.
  - Requested 30, saved 30; 0 discarded, 0 duplicates.
  - All 30 are PENDING and linked to project #2, with 30 distinct titles.
  - All 16 modules and all 7 categories are covered.
- **Review workflow:** checked on a copy of the database, so the real data stayed Pending.
  - Approve, reject and edit work; editing returns the test case to Pending.
  - An invalid transition returns 409; a wrong-project guard returns 404.
- **Tests:** `npm test --prefix server` passes 80 of 80.
- **Build:** `npm run build:client` passes.
- **Browser check** (headless, against the real backend; no data changed):
  - No console errors.
  - The literal script test data is shown as text and never executed.
  - No horizontal overflow at 390 px.

### Phase 5 deliverables: Playwright test execution (2026-12-18)

**Backend**
- Playwright 1.66 with Chromium (headless by default).
- Migration 4 (additive): `test_runs` and `test_run_results`. A result stores test case ID, execution ID, start and end time, duration, expected result, actual result, status (PASSED / FAILED / BLOCKED / SKIPPED), reason, error details, checks, logs and screenshot path.
- `server/src/execution/`:
  - `planner.js` matches each approved test case to a reviewed scenario, or blocks it with a reason.
  - `runner.js` runs one browser per run and a new isolated context per test, allows only the target origin, applies the timeouts, saves a screenshot on failure, re-checks APPROVED right before each test, and supports cancellation.
  - `adapters/saucedemo.js` holds 17 scenarios written from an inspection of the live site, a feature list, and the "not applicable" rules.
- Execution is limited to approved test cases at three levels: the plan, the run request, and a re-check before each test. Pending and rejected test cases are refused with 400. Overlapping runs get 409. Interrupted runs are marked failed at startup.

**Frontend**
- **Test Runs** page (replaces the demo page):
  - project picker and execution plan, with SauceDemo's supported and unsupported features;
  - **Run Approved Tests** button and live progress (total, passed, failed, blocked, skipped);
  - execution history.
- **Run details** page:
  - result filter and cancel button;
  - result viewer with IDs, times, expected and actual results, checks, error details, execution log and failure screenshot.
- **Project details:** a Run Tests link.

**SauceDemo compatibility of the 30 demo test cases** (based on an inspection of the live site):
- **15 executable:** TC-3, 4, 6, 7, 8, 9, 15, 16, 17, 19, 21, 22, 23, 26, 30.
- **15 not applicable, so Blocked:**
  - registration: TC-1, 2
  - lockout: TC-5
  - out of stock: TC-10
  - search: TC-11 to 13
  - price filter: TC-14
  - quantities: TC-18, 20
  - payment: TC-24, 25
  - order history: TC-27, 28
  - session timeout: TC-29

**Verification**
- `npm test --prefix server`: 93 of 93 passed, including 13 new execution tests.
- `npm run build:client` passes.
- **Live runs against https://www.saucedemo.com/** on a copy of the database, with all 30 approved in the copy only. The real database stays unapproved.
  - Run 2 (API) and run 5 (started from the UI): 3 passed, 11 failed, 16 blocked, 0 skipped. Both gave identical results.
  - A run whose browser could not start (a test-environment problem) recorded 0 passed and 15 skipped, with the reason.
- **Browser checks:**
  - Real environment (read-only): the plan, the "approve first" guidance and the disabled button work, with no console errors.
  - Copy environment: run from the UI, progress, history, run details and the screenshot viewer work, with no console errors.

## Conventions

- Backend routes are mounted in `server/src/routes/index.js` under `/api`; each feature gets `<feature>.routes.js` and `<feature>.controller.js`, with business logic in `services/`.
- Controllers and services raise expected errors with `new ApiError(status, message, { code, errors })`.
- Request input is validated with zod schemas in `validators/` through `middleware/validate.js`; handlers read `req.validated`.
- Database access only through `db/*Repository.js`; API objects are camelCase and never include internal file names or paths.
- Every outgoing HTTP request to user-influenced hosts uses `utils/safeHttp.js`. Gemini calls go only through `services/gemini.service.js` (a fixed Google endpoint, via the SDK).
- AI output is always validated with the Zod schemas in `validators/testCase.schemas.js` before it is stored.
- Frontend API calls go through `client/src/services/api.js`, one service file per feature.
- Pages live in `pages/`, shared UI in `components/`, page shells in `layouts/`.
- Generic building blocks go in `components/ui/`; feature-specific pieces go in `components/<feature>/`.
- New pages: add the route in `App.jsx` (lazy) and the menu item in `components/layout/navigation.js`, and use `PageHeader` (it also sets the browser tab title).
- Any sample content must be labelled with `DemoBadge` / `DemoNotice`.
- Pass memoized arrays to `DataTable`; it returns to page 1 whenever the `data` reference changes, or only when `resetKey` changes if one is given (use it when rows update in place).

### Phase 5.1: review actions, full-project runs and reports (2026-12-18)

**Root causes fixed**
- *No Approve option:* the Test Cases table only had a **Review** button; Approve/Reject existed only inside the details dialog. The API was fine. Rows now have **Approve** / **Reject** buttons, checkbox selection with **Approve selected** / **Reject selected** (always confirmed in a dialog that lists every test case), success and error banners, and immediate updates. Summary cards follow the project filter.
- *Run Approved Tests disabled:* correct behaviour. The button needs at least one approved test case, and none were approved. It now shows a tooltip with the reason. The approval checks were not weakened.

**Added**
- `GET /api/projects/:id/test-runs/compatibility` (read-only). The Test Cases page shows **Automatable / Not applicable** and offers **Select automatable pending**. Selecting never approves anything.
- `includeNotApproved` on run start: pending and rejected test cases are recorded in the run as **Blocked** (not applicable, planner reason) or **Skipped** (not approved). They are never queued for the browser.
- `GET /api/test-results/latest`: the Test Cases page shows the last execution status next to the review status (kept separate).
- Reports via `GET /api/test-runs/:runId/report?format=pdf|xlsx|csv`:
  - PDF via pdfkit (logo, summary, status bar, overview, expected vs actual, reasons, error details, failure screenshots, conclusion);
  - XLSX from a small dependency-free writer (`server/src/reports/xlsx.js`) with Summary, Test Cases and Execution Logs sheets;
  - CSV with formula-injection guard.
- **Test Runs** dashboard for the latest execution:
  - totals, pass rate, distribution bar (green / red / orange / grey) and date;
  - results with All / Passed / Failed / Blocked / Skipped filter;
  - **View Detailed Report**, **Download PDF / Excel / CSV**.
- **Run details** page: the same downloads and filter.

**Real run on Project #2 (real database, real https://www.saucedemo.com/, Chromium)**
- Backups: `server/data/testpilot.backup-before-approval-fix.db` and `server/data/testpilot.backup-before-approval-and-run.db`.
- The 15 compatible test cases (TC-3, 4, 6, 7, 8, 9, 15, 16, 17, 19, 21, 22, 23, 26, 30) were approved through the UI's bulk approval, on the user's authorisation. The other 15 remain Pending.
- **RUN-1: 30 test cases, 3 Passed (TC-6, 15, 30), 11 Failed, 16 Blocked, 0 Skipped**:
  - the 15 not-applicable test cases are Blocked;
  - TC-17 is "partly verified", because SauceDemo cannot add the same product twice.
- Failures are genuine differences between the generated expectations and the site, for example:
  - no user name in the header;
  - a different login error text;
  - the logo is not a link;
  - a blank 404 page;
  - no pagination, stock status or quantity selector;
  - no "Your cart is empty" text;
  - no return to checkout after sign-in;
  - no $5.99 shipping charge;
  - ZIP "ABCDE" accepted;
  - no order number or address.
- Test case definitions unchanged (compared with the backup); no projects, test cases or documents deleted.
- Backend: 95 tests pass. Client production build passes. Browser check: no console errors.

### Phase 5.2: run fix for any website and dialog positioning (2026-12-18)

- **Run Approved Tests did nothing for the second project:** its application URL (not SauceDemo) had no adapter, so the plan said "not supported", the button stayed disabled and the API answered 422.
  - Added `server/src/execution/adapters/website.js`, a generic, read-only adapter for any public website, registered after SauceDemo. It has two scenarios:
    - `website-health`: page load, script errors, broken requests and images, overflow, named sections, navigation links;
    - `website-navigation`: follows a named same-origin link or menu entry.
  - Unobservable expectations (for example component names like `StatCard`) are *not verifiable*, so the result is Blocked.
  - Unmatched test cases are Blocked with `noMatchReason`.
  - `startRun` re-checks the URL (public, DNS) before starting.
  - Test Runs page:
    - clears the previous project's plan when switching projects, and refuses to start until the selected project's plan has loaded;
    - shows "RUN-n started…" and errors;
    - shows a finished run only on its own project;
    - adds a per-test-case **Run** button.
- **Bulk confirmation dialog off-screen:** the page wrapper animates `transform` (fade-in, fill mode `both`), which made it the containing block of the `position: fixed` overlay, so dialogs were centred within the whole page height. `Modal` now renders through a React portal into `document.body`. Its body scrolls internally (`min-h-0`), and its height is capped with `90dvh`.

### Phase 5.3: real dashboard and reports, accurate Blocked results (2026-12-18)

**Demo data removed.** The Dashboard and Reports pages read only from SQLite. `client/src/data/demoData.js` and the
`DemoBadge`/`DemoNotice` components were deleted; placeholders such as "Last test run: Not run yet" now show the real
latest run. API failures show a visible error (never other data); empty projects show an empty state. Both pages
refresh every 10 s while visible and on window focus; the project filter is kept in the URL (`?projectId=`).

**New endpoint:** `GET /api/dashboard?projectId=` (all projects when omitted; 404 for an unknown project, 400 for an
invalid ID) - `server/src/db/dashboardRepository.js`. Migration v5 adds `report_exports` (run, format, time), written
when a report is downloaded, so "report generated" appears in the activity feed. `GET /api/test-runs` now also returns
`notApprovedBlocked` / `notApprovedSkipped`, and every result has `notApproved`.

**Dashboard calculations**
- Review status (Pending / Approved / Rejected) comes only from `test_cases.review_status`.
- Execution results (Passed / Failed / Blocked / Skipped) come only from `test_run_results`; every stored result is
  counted once, so a test case run three times contributes three results. Per-project rows add up to the totals.
- "Not approved" = results recorded (with *include not approved*) for test cases that were pending or rejected when the
  run started. They were never executed; they are part of Blocked/Skipped and shown separately. Recognised by the reason
  text written in `planNotApproved()`; stored rows are never modified.
- Latest result per test case = the result from the highest run ID that contains the test case, ignoring not-approved
  recordings and unfinished rows. Test cases without such a result are "never executed".
- Pass rate = Passed / (Passed + Failed); Blocked and Skipped are never counted as passed and are not in the
  denominator, which is shown next to the figure.
- Executed in browser = Passed + Failed + Blocked results that ran a scenario (`scenario_id` set).
- Active project = at least one test run started in the last 30 days.
- Activity = projects created, generations, approvals/rejections (from `test_case_review_history`, grouped per project,
  action and minute), runs and report downloads. Nothing is invented; there is no history before an event was stored.

**Generic website automation (no more "blocked without looking").** New reviewed scenarios in
`adapters/website.js`: sign-in form shown (fields, button, alignment), invalid credentials refused (one attempt with
obviously invalid data; never when a CAPTCHA is present - CAPTCHAs are not solved), protected route leads to sign-in
(fresh signed-out context), number field rejects a negative value (typed, never submitted), search field presence, and
a last-resort *feature presence* scenario that opens the site and reports whether the feature is shown, only described,
behind sign-in or missing. That scenario never passes. Planner rules block, with the reason, a successful sign-in (no
credentials are stored) and error-boundary tests (need code changes).
