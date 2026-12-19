---
title: TESTPILOT AI
subtitle: AI-Powered Software Testing and Automation Platform
document: Complete Technical Project Documentation
version: Application version 0.5.0 (server and client)
date: 18 December 2026
author: Deepak Singh
---

<!-- toc -->

# 1. Project Overview

## 1.1 What is TestPilot AI?

TestPilot AI is a web application that helps a tester or developer go from *"here is my application and its requirements"* to *"here are reviewed sanity test cases, their real browser results and a downloadable test report"*. It combines three things in one workflow:

1. **Project intake**: a project links a public GitHub repository, the URL of the running web application, and up to five requirement documents (PDF, TXT or Markdown).
2. **AI test design**: Google Gemini reads a controlled, cleaned summary of that project and proposes manual sanity test cases (title, module, steps, test data, expected result, confidence and sources). Every suggestion is stored as *Pending* and must be reviewed by a human.
3. **Real execution and reporting**: approved test cases are executed in a real Chromium browser with Playwright through *reviewed, predefined automation scenarios*. Every result (Passed, Failed, Blocked or Skipped) is stored in SQLite with checks, logs, timing and failure screenshots, and can be downloaded as a PDF, Excel or CSV report.

## 1.2 Why was it developed?

Writing sanity test cases by hand is repetitive, and AI-generated tests are only useful if a person can check them and see what really happens in a browser. TestPilot AI was built to show a safe, end-to-end design for this: the AI only *suggests*, a human *decides*, and the browser *verifies*. It deliberately never executes AI-generated code.

## 1.3 Problem it solves

| Problem | How TestPilot AI addresses it |
| --- | --- |
| Test cases are slow to write from requirements | Gemini drafts up to 30 test cases at a time from the project's documents and repository structure |
| AI output can be wrong or invented | Strict JSON schema, server-side validation, source references, confidence scores and mandatory human review |
| "Did it really pass?" | Results come from real Chromium runs; a test case passes only when every expected check was actually observed |
| Unsupported tests silently look green | Tests that cannot be verified are reported as **Blocked** with a concrete reason, never as Passed |
| Results are scattered | One dashboard, run history and downloadable PDF/Excel/CSV reports, all from the same SQLite database |

## 1.4 Intended users

- QA engineers and testers who need a quick sanity test suite for a web application.
- Developers who want a first set of test ideas from their requirements and a smoke check of their deployed site.
- Students and reviewers who want to see a complete, working AI + automation architecture.

## 1.5 Objectives and scope

**Objectives:** generate useful test cases with AI under strict safety rules; keep humans in control of what runs; execute in a real browser; report honestly; keep all data local and persistent.

**Scope (implemented):** a single-user local web application (no login), one SQLite database, public web targets, Chromium only, a dedicated automation adapter for the public SauceDemo demo shop and a generic adapter for any other public website.

**Out of scope (today):** user accounts, mobile (Android/iOS) app testing, scheduled runs, CI/CD, cloud deployment. See *Future Scope*.

# 2. Technology Stack

All versions below were read from the installed `node_modules` packages and `package.json` files on 18 December 2026.

## 2.1 Overview

| Layer | Technology | Version | Role in TestPilot AI |
| --- | --- | --- | --- |
| Runtime | Node.js | ≥ 22.12 required (verified on 24.21.0) | Runs the backend, build tools and tests |
| Frontend framework | React + React DOM | 19.3.1 | Single-page user interface |
| Build tool / dev server | Vite (+ @vitejs/plugin-react) | 8.4.4 | Dev server on port 5173, production build |
| Styling | Tailwind CSS (+ @tailwindcss/vite) | 4.3.5 | Utility-first styling, dark navy theme |
| Routing | React Router DOM | 7.18.8 | Client-side pages and URL parameters |
| Charts | Recharts | 3.11.3 | Dashboard execution history and project charts |
| Icons | lucide-react | 1.94.0 | Interface icons |
| HTTP client | Axios | 1.22.0 | Frontend calls to the REST API |
| Backend framework | Express | 5.3.0 | REST API under `/api` |
| Validation | Zod | 4.6.7 | Validates every request (params, query, body) and AI output |
| Database | SQLite via better-sqlite3 | 13.2.0 | Persistent storage in `server/data/testpilot.db` |
| AI | Google Gen AI SDK (`@google/genai`) | 3.11.1 | Calls Gemini for structured test case generation |
| Browser automation | Playwright (Chromium) | 1.66.1 | Executes approved test cases in a real browser |
| File uploads | Multer | 2.5.0 | Multipart upload of requirement documents (in memory) |
| PDF text extraction | unpdf | 3.1.0 | Extracts text from uploaded PDF documents |
| PDF reports | PDFKit | 0.21.0 | Generates the PDF execution report |
| Excel reports | Own XLSX writer (`server/src/reports/xlsx.js`) | – | Dependency-free Office Open XML writer using Node's `zlib` |
| Configuration | dotenv | 18.0.10 | Loads `server/.env` |
| CORS | cors | 2.8.6 | Allows only the configured frontend origin |
| Dev tooling | concurrently | ^10.1.0 | `npm run dev` starts backend and frontend together |
| Backend tests | Node.js built-in test runner (`node --test`) | Node 24 | 102 automated backend tests |

## 2.2 What is *not* used

To avoid any confusion: there is **no** TypeScript, no ORM, no authentication library, no Docker/hosting configuration and no CI pipeline in the repository. Authentication is not implemented (the interface shows a placeholder "Local User"). Deployment is local only.

## 2.3 Gemini model configuration

- Default model (code constant `DEFAULT_GEMINI_MODEL` in `server/src/config/env.js`): **`gemini-3.5-flash-lite`**.
- The model actually configured in this installation (`GEMINI_MODEL` in `server/.env`, confirmed by `GET /api/gemini/status`): **`gemini-3.5-flash-lite`**.
- Request timeout: 120 s by default (`GEMINI_TIMEOUT_MS`, allowed 10–300 s).
- The API key (`GEMINI_API_KEY`) is read only on the server and is never returned by any endpoint, stored in SQLite or sent to the browser.

# 3. Programming Languages

| Language | Where | Why |
| --- | --- | --- |
| **JavaScript (ES modules)** | All backend code (`server/src`), tests (`server/test`), frontend logic | One language across the stack; `"type": "module"` in both packages |
| **JSX** | React components and pages (`client/src/**/*.jsx`) | Declarative UI with React |
| **HTML** | `client/index.html` (Vite entry) | Hosts the single-page application |
| **CSS** | `client/src/index.css` (Tailwind 4 `@theme` tokens: navy, primary and chart colours) | Theme and global styles; components use Tailwind utility classes |
| **SQL** | Schema migrations in `server/src/db/database.js`, queries in `server/src/db/*Repository.js` | SQLite tables, indexes and all reads/writes (prepared statements) |
| **JSON** | Configuration, API payloads, Gemini structured output, columns such as `test_steps_json` | Data exchange and storage of lists |
| **Markdown** | `README.md`, `docs/`, accepted requirement documents | Documentation |

TypeScript, Python or other languages are not used.

# 4. Frontend Architecture

## 4.1 Structure

```text
client/
├── index.html
├── vite.config.js
└── src/
    ├── main.jsx, App.jsx           # entry point and routes
    ├── index.css                   # Tailwind theme
    ├── layouts/MainLayout.jsx      # sidebar + header + page outlet
    ├── components/
    │   ├── layout/                 # Header, Sidebar, Logo, navigation
    │   ├── ui/                     # Button, Card, DataTable, Modal, StatCard, StatusBadge, ...
    │   ├── dashboard/              # TestTrendsChart, ProjectComparison, DistributionBar, RecentActivity, RecentProjects
    │   ├── projects/               # FileDropzone, ProjectCard, ProjectMeta
    │   ├── testCases/              # TestCaseDetailsModal, ConfidenceBadge
    │   └── testRuns/               # RunProgress, RunDashboard, TestResultModal, ReportDownloads, ResultStatusFilter
    ├── pages/                      # one file per route (see 4.3)
    ├── services/                   # Axios API modules (api.js, project, testCase, testRun, dashboard, ...)
    ├── hooks/                      # useProjects, useBackendHealth, useDocumentTitle, useClickOutside
    ├── context/SidebarContext.jsx
    └── utils/                      # format, analytics, validation, testCaseMeta, testRunMeta, constants
```

## 4.2 Key design points

- **One Axios instance** (`services/api.js`) with `baseURL = VITE_API_BASE_URL` (default `http://localhost:5000/api`). Error messages from the backend are unified by `services/apiErrors.js`.
- **Pages are lazy-loaded** routes inside `MainLayout`; the header shows a live "API online/offline" badge (`GET /api/health`, re-checked every 30 s).
- **No demo data**: every figure comes from the API. When an API call fails the page shows a visible error; when there is no data it shows an empty state.
- **Project filters live in the URL** (`?projectId=`), so a refresh or a shared link shows the same view.
- Modals are rendered with a React portal so they stay centred and scrollable on every screen size.

## 4.3 Pages

| Route | Page | Purpose and main interactions | Backend APIs used |
| --- | --- | --- | --- |
| `/` | **Dashboard** | Project filter (All / one project); project, review and execution statistics; pass rate with its denominator; result and review distribution bars; latest run; execution history chart; project-wise comparison; recent activity; auto-refresh every 10 s | `GET /dashboard`, `GET /projects` |
| `/projects` | **Projects** | Search and browse saved projects as cards | `GET /projects` |
| `/projects/new` | **New Project** | Form with live validation; verifies the GitHub repository before saving; optional document upload | `POST /github/verify`, `POST /projects`, `POST /projects/:id/documents` |
| `/projects/:id` | **Project Details** | Repository analysis (languages, files), application URL, **requirements management** (upload, view extracted text, delete documents), test case counts, last test run, delete project | `GET /projects/:id`, documents endpoints, `GET /projects/:id/test-cases` (its `counts`), `GET /projects/:id/test-runs`, `DELETE /projects/:id` |
| `/test-cases/generate` | **Generate Test Cases** | Choose project, number (1–30) and categories; preview the AI context; generate with Gemini | `POST /projects/:id/analyze`, `POST /projects/:id/test-cases/generate` |
| `/test-cases` | **Test Cases (review)** | Filter/search; per-row Approve/Reject; bulk approve/reject with confirmation; details modal to edit; automation compatibility badge; latest execution result per test case | `GET /test-cases`, `GET /test-cases/:id`, `PATCH /test-cases/:id`, `POST …/approve`, `POST …/reject`, `GET /projects/:id/test-runs/compatibility`, `GET /test-results/latest` |
| `/test-runs` | **Test Runs (execution)** | Choose project; execution plan (what will run, what is blocked and why); **Run Approved Tests** or run a single test case; live progress; latest-run dashboard; run history | `GET /projects/:id/test-runs/plan`, `POST /projects/:id/test-runs`, `GET /test-runs`, `GET /test-runs/:id` |
| `/test-runs/:runId` | **Run Details** | Counters, filters by result, per-test details (expected vs actual, checks, logs, screenshot), cancel a running run, report downloads | `GET /test-runs/:id`, `POST /test-runs/:id/cancel`, `GET /test-results/:id`, `…/screenshot`, `…/report` |
| `/reports` | **Reports** | One row per real run: project, target URL, time, duration, counts, pass rate; View details; Download PDF / Excel / CSV; project filter and search | `GET /test-runs?projectId=`, `GET /test-runs/:id/report?format=` |
| `/settings` | **Settings** | Backend health, Gemini status (model, key configured yes/no), connection test, GitHub token status | `GET /health`, `GET /gemini/status`, `POST /gemini/test`, `GET /github/status` |
| `/help` | **Help** | Workflow explanation and FAQ | – |

There is no separate "requirements" page: requirements are the documents managed on the Project Details page.

# 5. Backend Architecture

## 5.1 Request pipeline

![System architecture](architecture/system-architecture.svg)

*Figure 1 – System architecture (also in `docs/architecture/system-architecture.svg`).*

Each request passes through: **Express router** (`/api`) → **`validate` middleware** (Zod schemas; the parsed values are placed on `req.validated`) → **controller** (translates HTTP to service calls) → **service** (business rules) → **repository** (SQL with better-sqlite3) → JSON response. Errors thrown anywhere reach one **central error handler**.

## 5.2 Folder structure

```text
server/src/
├── server.js                 # starts the HTTP server, opens the database
├── app.js                    # Express app: CORS, JSON parser (1 MB), /api routes, 404, error handler
├── config/env.js             # validated configuration from server/.env
├── routes/                   # health, projects, github, test-cases, test-generations, gemini,
│                             # test-runs, test-results, execution, dashboard
├── controllers/              # project, document, github, testCase, testRun, health
├── services/                 # project, document, github, repositoryAnalysis, textExtraction,
│                             # projectContext, gemini, testGeneration, testCase, testRun, report
├── db/                       # database.js (connection + migrations) and repositories
├── execution/                # planner.js, runner.js, testContext.js, adapters/{saucedemo,website,index}.js
├── reports/                  # pdf.js (PDFKit), xlsx.js (XLSX writer)
├── middleware/               # validate, upload (Multer), notFound, errorHandler
├── validators/               # Zod schemas: project, testCase, testRun
└── utils/                    # ApiError, networkSafety (SSRF), safeHttp, githubUrl
```

## 5.3 Responsibilities of major files

| File | Responsibility |
| --- | --- |
| `config/env.js` | Reads and validates every setting (port, CORS origin, data folder, Gemini model/timeout, GitHub URL, execution timeouts, headless mode) |
| `db/database.js` | Opens SQLite (WAL, foreign keys, busy timeout), runs migrations v1–v5, marks interrupted generations/runs as failed on start-up |
| `services/github.service.js` | Read-only GitHub REST calls (repository, root contents, tree, languages) through `safeHttp`, with rate-limit messages |
| `services/document.service.js` + `textExtraction.service.js` | Validates uploads by extension **and** content, saves them under random names, extracts text (unpdf for PDF) |
| `services/projectContext.service.js` | Builds the limited, cleaned context sent to Gemini |
| `services/testGeneration.service.js` + `gemini.service.js` | Prompting, structured output, validation, one repair retry, de-duplication, storage |
| `services/testCase.service.js` | Listing, editing and the review state machine (approve/reject) with history |
| `services/testRun.service.js` | Execution plan, compatibility, starting/cancelling runs, latest results |
| `execution/planner.js` | Decides per test case: run with a scenario, or Blocked with a reason |
| `execution/runner.js` | Runs queued results in Chromium, records checks, logs, screenshots and timing |
| `services/report.service.js`, `reports/*` | Builds report data from SQLite and renders PDF, XLSX and CSV |
| `db/dashboardRepository.js` | Read-only aggregate queries for the dashboard and activity feed |

## 5.4 Response format and error handling

Successful responses: `{ "success": true, "message": "...", "data": ... }`.

Errors: `{ "success": false, "message": "...", "code"?: "...", "errors"?: [{ "field", "message" }] }`. The error handler converts known errors (Zod validation → 400 `VALIDATION_FAILED`, Multer limits → 400/413, malformed JSON → 400, oversized body → 413) and hides internal details (stack traces, SQL, file paths), which are only logged on the server. Unknown routes return 404.

## 5.5 Validation

Every route that takes input validates it with Zod before the controller runs: numeric IDs (positive 32-bit integers), enums (categories, priorities, review statuses, report formats), text limits, GitHub URLs (only `github.com/owner/repo`), application URLs (http/https, no credentials, no internal hosts). AI output is validated with a separate Zod schema.

# 6. Database Design

## 6.1 Storage

- Engine: SQLite through **better-sqlite3** (synchronous, prepared statements).
- File: `server/data/testpilot.db` (created on first start; `DATA_DIR` can move the folder). Journal mode WAL; `foreign_keys = ON`.
- Schema version tracked with `PRAGMA user_version`; current version **5**. Migrations only add tables or columns; an existing database is never replaced.
- Files: uploaded documents in `server/data/uploads/project-<id>/` (random names); failure screenshots in `server/data/screenshots/project-<id>/run-<id>/result-<id>.png`.

## 6.2 ER diagram

![Database ER diagram](architecture/database-er-diagram.svg)

*Figure 2 – Entity-relationship diagram generated from the real schema (`docs/architecture/database-er-diagram.svg`).*

## 6.3 Tables

| Table | Purpose | Important columns | Keys and relations |
| --- | --- | --- | --- |
| `projects` | A tested application | `name`, `github_url`, `owner`, `repository_name`, `application_url`, `description`, `repository_status` (pending/connected/partial/failed), `documentation_count` | PK `id` |
| `repository_analyses` | Snapshot of the GitHub repository | `status`, languages, root entries, relevant source file paths, totals, `analyzed_at` | PK/FK `project_id` → projects (1 : 0..1) |
| `documents` | Uploaded requirement files | `original_filename`, `stored_filename` (unique), `mime_type` (PDF/TXT/MD), `file_size`, `extracted_text_status` | FK `project_id` → projects |
| `document_texts` | Extracted text of a document | `content`, `char_count`, `truncated` | PK/FK `document_id` → documents (1 : 1) |
| `test_generations` | One Gemini generation request | `model_name`, `generation_status`, requested/generated/discarded/duplicate counts, `categories_json`, `context_summary`, `ai_notes`, `error_message` | FK `project_id` → projects |
| `test_cases` | AI-suggested (and human-edited) test case | `title`, `module`, `description`, `category`, `priority`, `preconditions`, `test_steps_json`, `test_data`, `expected_result`, `source_references_json`, `assumptions_json`, `confidence`, `review_status` | FK `project_id` → projects; FK `generation_id` → test_generations (set NULL on delete) |
| `test_case_review_history` | Audit trail of review actions | `action` (APPROVE/REJECT/EDIT), `previous_status`, `new_status`, `changed_at` | FK `test_case_id` → test_cases |
| `test_runs` | One execution run | `status` (running/completed/failed/cancelled), `browser`, `target_url`, `adapter_id`, counters `total/passed/failed/blocked/skipped`, `settings_json`, `error_message`, `cancel_requested`, timestamps | FK `project_id` → projects |
| `test_run_results` | Result of one test case in one run | `status` (QUEUED/RUNNING/PASSED/FAILED/BLOCKED/SKIPPED), `scenario_id`, `actual_result`, `reason`, `error_details`, `checks_json`, `logs_json`, `screenshot_file`, `started_at`, `ended_at`, `duration_ms` | FK `run_id` → test_runs; FK `test_case_id` → test_cases |
| `report_exports` | Log of downloaded reports (activity feed) | `format` (pdf/xlsx/csv), `created_at` | FK `run_id` → test_runs |

All foreign keys use `ON DELETE CASCADE` (except `generation_id`, which is set to NULL), so deleting a project removes its documents, test cases, runs, results and report logs, and the backend also removes its files.

## 6.4 How data is read and written

Repositories (`server/src/db/*Repository.js`) contain all SQL. Writes that belong together use transactions (for example, creating a run with all its result rows). Review status changes are *conditional updates* (`WHERE review_status = <expected>`) so two simultaneous clicks cannot both succeed. Reports and the dashboard read the same tables, so they always agree.

**Dashboard counting rules** (documented in code and in `docs/PROJECT_MASTER.md`):

- Review status counts come only from `test_cases`; execution results only from `test_run_results`. They are never mixed.
- Every stored result is counted exactly once; a test case run three times contributes three results.
- *Latest result per test case* = the result from the highest run ID that contains the test case.
- **Pass rate = Passed ÷ (Passed + Failed)**; Blocked and Skipped are never counted as passed, and the denominator is shown next to the figure.
- Results recorded for test cases that were *not approved* when a run started are flagged "not approved, never executed".

# 7. Gemini AI Integration

## 7.1 How requirements reach the AI

`projectContext.service.js` builds a **limited, cleaned context** from data already stored in SQLite: project name, URL and description; repository metadata (top 10 languages as percentages, up to 100 root entries, up to 300 relevant source file paths); the extracted text of uploaded documents (60,000 characters in total, with a fair share per document and duplicate paragraphs removed); and up to 100 existing test case titles (to avoid duplicates). Nothing is downloaded or executed while building it. `POST /api/projects/:id/analyze` shows this context summary before generating.

## 7.2 Prompt and safety design

- A fixed **system instruction** defines the role and security rules. The project context is placed in the user message inside `<untrusted_project_context>` tags; the model is told to treat it as data and to ignore any instructions found in it (prompt-injection defence). The tags are neutralised inside the data so it cannot "close" the block.
- Test steps must be plain-language human actions: **no code, selectors, scripts or Playwright/Selenium code**.
- The request asks for **structured JSON** (`responseMimeType: application/json` with a JSON schema limited to the selected categories), temperature 0.3, up to 32,768 output tokens; prompts larger than 120,000 characters are refused (413).

## 7.3 Generation pipeline

1. `POST /api/projects/:id/test-cases/generate` with `count` (1–30, default 10) and `categories` (FUNCTIONAL, UI, FORM_VALIDATION, NEGATIVE, NAVIGATION, ERROR_HANDLING, SECURITY).
2. A `test_generations` row is created (status *running*); only one generation per project at a time (409).
3. Gemini's answer is parsed with `JSON.parse` only (never evaluated) and validated with Zod: categories, priorities, lengths, number of steps, no code in steps, source references checked against known sources.
4. If the answer is malformed, **one controlled repair request** lists the problems; the better of the two answers is used.
5. Test cases are de-duplicated (normalised titles, within the answer and against existing ones) and stored with `review_status = PENDING`. The generation records generated, discarded and duplicate counts.

## 7.4 Review workflow

| From | Action | To |
| --- | --- | --- |
| Pending, Rejected | Approve | **Approved** |
| Pending, Approved | Reject | **Rejected** |
| any | Edit (title, steps, expected result, …) | **Pending** (must be reviewed again) |

Every action is written to `test_case_review_history`. Approval is never automatic, and only *Approved* test cases are executed.

## 7.5 Error handling

The SDK is configured with a single attempt (retries are decided by TestPilot, never silently). Errors are translated into safe messages: missing key → 503; rate limit/quota → 429; invalid key → configuration error; unknown model → 404 message; timeout; blocked or empty response; invalid output → 502 `AI_INVALID_OUTPUT`. A failed generation is stored with its error message, and nothing partial is saved unless it passed validation.

**Important:** the AI never writes automation code. Execution is done by reviewed, predefined Playwright scenarios that are *matched* to approved test cases (section 8).

# 8. Playwright Test Automation

## 8.1 Execution workflow

![Test execution flow](architecture/execution-flow.svg)

*Figure 3 – Test execution flow (`docs/architecture/execution-flow.svg`).*

1. **Select a project** on the Test Runs page; the execution plan is loaded (`GET /projects/:id/test-runs/plan`).
2. **Review and approve** test cases (Test Cases page).
3. **Start**: *Run Approved Tests* (or *Run* on one test case) calls `POST /projects/:id/test-runs`.
4. **Validation**: the project must exist, selected IDs must belong to it and be approved (400 otherwise), only one run may be in progress (409), the target must be supported, and a public target's host must resolve to public IP addresses (422 otherwise).
5. **Planning**: the adapter for the project's URL is chosen; each test case is planned (see 8.2).
6. The run and its result rows are created (QUEUED, or BLOCKED/SKIPPED with a reason) and the API answers **202 Accepted**; the browser polls progress.
7. **Playwright launches Chromium** (headless by default).
8. For each queued test case: check for cancellation, re-check that it is still Approved, open a **new isolated browser context**, run the matched scenario under timeouts.
9. **Checks, logs and screenshots** are recorded; failed tests get a full-page screenshot.
10. Results are saved to SQLite; the run counters and status are updated. The Dashboard and Reports read them immediately (both refresh automatically).

## 8.2 Planner and adapters

The planner (`execution/planner.js`) applies, in order: (1) the adapter's *unsupported* rules → **Blocked** with the rule's reason; (2) the first scenario whose matcher accepts the test case → **Run**; (3) otherwise **Blocked** with the adapter's reason. Adapters are registered most-specific first:

| Adapter | Target | Scenarios (reviewed automation) |
| --- | --- | --- |
| **SauceDemo** (`adapters/saucedemo.js`) | only `https://www.saucedemo.com` (public demo shop) | locked-out user, logout + Back button, required login fields, invalid login, valid login, guest access guard, logo navigation, unknown page, mobile menu, product sorting, product listing, product details, add to cart, remove from cart, checkout totals, checkout information validation, order confirmation (simulated checkout of the demo shop, no real purchase) |
| **Generic website checks** (`adapters/website.js`) | any public http(s) website | page load & health (HTTP status, visible content, script errors, broken requests/images, desktop and 390 px phone overflow, named sections), navigation to a named page/section, sign-in form shown, invalid sign-in refused (never on CAPTCHA forms), protected page leads to sign-in, number field rejects negative values, search field presence, feature presence (reports whether a feature is shown, only described, behind sign-in or missing) |

The SauceDemo adapter signs in with the shop's published demo account; this is not a secret.

## 8.3 Outcome rules (no fabricated passes)

A scenario records **checks**: *passed*, *failed* or *unverifiable*. The outcome is computed in `testContext.js`:

- any failed check → **FAILED** (with the observed problem and a screenshot);
- otherwise any unverifiable check → **BLOCKED** ("Partly verified. Not verifiable on the target: …");
- **PASSED** only when at least one check exists and all checks passed;
- no checks → FAILED ("No expectation was checked").

**Blocked** therefore always carries a reason, for example: a feature that exists only in a mobile app, a sign-in form protected by a CAPTCHA (CAPTCHAs are never solved), a successful sign-in that needs real credentials (TestPilot stores none), or an error boundary that cannot be triggered without changing the application code. **Skipped** means not executed (cancelled run, browser not installed, test case no longer approved, or a non-approved test case recorded for the report).

## 8.4 Browser contexts, timeouts and safety

| Setting | Value (default) | Environment variable |
| --- | --- | --- |
| Browser | Chromium, one browser per run | – |
| Context per test case | new isolated context, viewport 1280×800, downloads disabled, service workers blocked | – |
| Action timeout | 10 s | `EXECUTION_ACTION_TIMEOUT_MS` |
| Navigation timeout | 30 s | `EXECUTION_NAVIGATION_TIMEOUT_MS` |
| Per-test timeout | 90 s | `EXECUTION_TEST_TIMEOUT_MS` |
| Headless | true | `EXECUTION_HEADLESS` |

- **Origin lock**: every request from the page to another origin is aborted (`context.route`), so a test can only reach the project's own site.
- **Target URL validation**: application URLs must be http/https without credentials; loopback, private, link-local (including cloud metadata 169.254.169.254), carrier-grade NAT, multicast and reserved ranges are refused, also after DNS resolution.
- **Cancellation**: `POST /test-runs/:id/cancel` sets a flag; the runner stops before the next test case and marks the remaining ones Skipped.
- **Crash safety**: runs left "running" by a stopped server are marked failed on start-up and unfinished results Skipped.
- **Screenshots** are served only through `GET /test-results/:id/screenshot`; logs (up to a fixed limit per result) are stored as JSON.

# 9. Report Generation

Reports are generated on demand from SQLite by `GET /api/test-runs/:runId/report?format=pdf|xlsx|csv` (409 while the run is still in progress). `report.service.js` loads the run, the project and every result with its logs, computes the summary (totals, passed, failed, blocked, skipped, executed, pass rate of all test cases, pass rate of executed test cases, not-approved count) and a written conclusion. The file is sent as an attachment named `testpilot-report-<project>-run-<id>.<ext>`. Each download is logged in `report_exports`.

| Format | Library | Contents |
| --- | --- | --- |
| **PDF** | PDFKit (A4) | Header band with logo; project and run details (run ID, target URL, browser, adapter, start/end, duration); summary tiles; status distribution bar; overall summary; results overview table; detailed results per test case (expected vs actual, reason, error, checks, timing); failure screenshots; final testing conclusion; page footers |
| **Excel (.xlsx)** | Own XLSX writer (zlib) | Sheet *Summary* (run and project details, counters, pass rates); sheet *Test Cases* (15 columns, frozen header, auto-filter); sheet *Execution Logs* (one row per log entry) |
| **CSV** | built-in | UTF-8 with BOM, CRLF, one row per result with run ID, project, URL and the same 15 detail columns; cells starting with `= + - @` are prefixed to prevent spreadsheet formula injection |

The 15 detail columns are: Test Case ID, Title, Module, Review Status, Execution Status, Expected Result, Actual Result, Reason, Error Details, Checks, Automation Scenario, Started At, Ended At, Duration (ms), Screenshot Path.

Users download reports from the **Reports** page (each row), the **Run Details** page and the latest-run panel on **Test Runs**.

# 10. Complete Application Workflow

![Application workflow](architecture/application-workflow.svg)

*Figure 4 – End-to-end workflow (`docs/architecture/application-workflow.svg`).*

1. **Create project** – name, public GitHub repository URL and application URL. The repository is verified through the GitHub API before saving.
2. **Repository analysis** – languages, root entries and relevant source file paths are stored (read-only, nothing is cloned or run).
3. **Upload requirements** – up to 5 PDF/TXT/MD files of 10 MB; text is extracted and stored.
4. **Analyze context** – preview what will be sent to Gemini.
5. **Generate** – Gemini returns structured test cases, which are validated, de-duplicated and stored as **Pending**.
6. **Review** – edit, approve or reject (single or bulk). The compatibility badge shows which test cases the automation can verify.
7. **Execution plan** – shows, before running, which approved test cases will run and which are blocked and why.
8. **Playwright execution** – real Chromium run with live progress and optional cancellation.
9. **Results and logs** – checks, actual results, reasons, logs and failure screenshots per test case.
10. **SQLite storage** – everything persists across restarts.
11. **Dashboard** – live statistics, charts and activity, filterable by project.
12. **Reports** – PDF, Excel and CSV downloads for every run.

# 11. Project Features

## 11.1 Completed and verified

| Area | Features |
| --- | --- |
| Projects | Create with validation and GitHub verification; list, search, details; delete with cascade (including files) |
| Repository analysis | Metadata, languages, root entries, relevant files; works without a token (60 GitHub requests/hour) or with `GITHUB_TOKEN` |
| Requirements | Upload PDF/TXT/MD (content-checked), text extraction, view text, delete; max 5 × 10 MB |
| AI generation | Context preview; Gemini structured output; validation, repair retry, de-duplication; generation history |
| Review | Edit, approve, reject, bulk actions with confirmation, review history, compatibility badges |
| Execution | Execution plan; run all approved or one test case; isolated Chromium contexts; origin lock; timeouts; cancellation; screenshots; logs; crash recovery |
| Results | Run history, run details with filters, per-result modal with checks/logs/screenshot, latest result per test case |
| Reports | PDF, Excel and CSV per run; Reports page with project filter and search |
| Dashboard | Real statistics by project, pass rate with denominator, distribution bars, execution history chart, project comparison, real activity feed, auto-refresh |
| Settings | Backend health, Gemini status and connection test, GitHub token status |
| Safety | SSRF protection, CORS restriction, Zod validation everywhere, prompt-injection defences, no secrets in browser or database, CSV injection guard |

## 11.2 Partially implemented

- **Automation coverage**: only SauceDemo has a full application-specific adapter. Other websites receive generic checks; behaviour-specific test cases (calculations, form submission, search results, signed-in screens) are reported as Blocked with what was observed.
- **Global search** in the header is a placeholder (disabled, "coming in a later phase").
- **User menu** shows a local placeholder user; there are no accounts.

## 11.3 Planned (not implemented)

Authentication and roles, scheduled runs, CI/CD integration, additional browsers, mobile app testing and cloud deployment are **not** implemented (see section 16).

# 12. Testing and Verification

All results below were produced on 18 December 2026 on Windows 11 with Node.js 24.21.0.

## 12.1 Backend automated tests

Command: `npm test --prefix server` (Node's built-in test runner, `--test-concurrency=1`).

| Test file | Tests | Covers |
| --- | --- | --- |
| `api.test.js` | 31 | health, project validation and IDs, GitHub integration (real API), document uploads and limits |
| `networkSafety.test.js` | 8 | blocked IPv4/IPv6 ranges, URL rules, DNS checks |
| `safeHttp.test.js` | 11 | safe HTTP client: redirects, size and time limits, header stripping |
| `restart.test.js` | 1 | data persists across a real backend restart |
| `testCases.test.js` | 29 | Gemini configuration and failures, AI output validation, persistence, duplicates, review |
| `testRuns.test.js` | 22 | planning, real Chromium runs against local fixture pages, reports, generic website checks, dashboard statistics vs SQL |
| **Total** | **102** | **102 passed, 0 failed** (16 suites, about 38 s) |

Tests use a temporary data folder, never the real database. Gemini is mocked at the HTTP layer (no paid calls). GitHub tests call the real GitHub API and need remaining rate limit; when GitHub's unauthenticated limit (60/hour) is exhausted they fail with HTTP 429. The final run used a `GITHUB_TOKEN` supplied only to the test process.

*Note:* during documentation, one run showed **101/102** because a new dashboard test compared a report-download activity entry too strictly (downloads within the same minute are grouped, for example "pdf,xlsx,csv"). The assertion was corrected and the complete suite then passed **102/102**.

## 12.2 Frontend build

Command: `npm run build --prefix client` (Vite 8) – **succeeded** (built in about 1 s). The largest chunk is the Dashboard page (about 440 kB, 125 kB gzipped) because it contains Recharts.

## 12.3 Browser and Playwright verification

Verified on the real local application (backend port 5000, Vite port 5173, real database) with scripted Chromium sessions:

- Dashboard values compared with direct SQL queries for *All projects* and for each project: projects, test cases by review status, runs and results by status all matched; project switching and browser refresh showed the same data.
- Two real runs were started from the Test Runs page: a SauceDemo project run (3 passed, 11 failed, 16 blocked, of which 15 were not-approved test cases recorded but never executed) and a public website project run (1 passed, 9 blocked with observation-based reasons). The Dashboard and Reports updated without reloading.
- PDF, Excel and CSV reports were downloaded from the Reports page and checked (valid `%PDF` and ZIP signatures, CSV with BOM).
- API failure (simulated in the browser) showed visible error messages and no figures; an empty project showed an empty state.

## 12.4 Database verification

At the time of writing the database contained 2 projects, 40 test cases (25 approved, 15 pending), 11 runs and 168 stored results (21 passed, 55 failed, 92 blocked); schema version 5. Historical runs were never modified.

## 12.5 Known limitations

See section 15.2.

# 13. Installation and Setup Guide (Windows)

## 13.1 Required software

| Software | Notes |
| --- | --- |
| **Node.js 22.12 or newer** (LTS) | https://nodejs.org – the installer includes npm. Check with `node -v` |
| **Git** | https://git-scm.com – to clone the repository |
| **Visual Studio Code** (recommended) | https://code.visualstudio.com – open the project folder with *File → Open Folder* |
| Internet access | For npm packages, the Chromium download, GitHub and Gemini |
| Gemini API key | Free key from https://aistudio.google.com/apikey (needed only for AI generation) |

If `npm install` tries to compile `better-sqlite3`, install the "Desktop development with C++" workload of Visual Studio Build Tools and install again (prebuilt binaries are normally used).

## 13.2 Project folder structure

```text
testpilot-ai/
├── package.json        # root scripts (install:all, dev, build:client, ...)
├── client/             # React + Vite frontend
├── server/             # Express backend, SQLite data in server/data/ (created automatically)
└── docs/               # documentation and diagrams
```

## 13.3 Install

Open **PowerShell** in the folder where you want the project:

```powershell
git clone https://github.com/GymloverDeepak/testpilot-ai.git
cd testpilot-ai
npm run install:all
copy server\.env.example server\.env
cd server
npx playwright install chromium
cd ..
```

## 13.4 Configure environment variables

Edit `server\.env` (never commit this file). Use your own values in place of the placeholders:

```ini
PORT=5000
CLIENT_URL=http://localhost:5173
GEMINI_API_KEY=your-gemini-api-key-here
GEMINI_MODEL=gemini-3.5-flash-lite
# Optional: raises the GitHub limit from 60 to 5,000 requests/hour
GITHUB_TOKEN=your-github-token-here
```

The frontend needs no configuration by default. To change the API address, copy `client\.env.example` to `client\.env` and set `VITE_API_BASE_URL` (only `VITE_` variables reach the browser, so never put secrets there).

## 13.5 Start the application

```powershell
npm run dev
```

This starts the backend on **http://localhost:5000** (auto-restarts on changes) and the frontend on **http://localhost:5173**. Open http://localhost:5173 in a browser; the header shows **API online** when the backend is reachable. Backend health check: http://localhost:5000/api/health.

Other commands: `npm run dev:server`, `npm run dev:client`, `npm run start:server`, `npm run build:client`, `npm test --prefix server`.

# 14. API Documentation

Base URL: `http://localhost:5000/api`. All bodies are JSON unless stated. Success: `{ success: true, message, data }`. Error: `{ success: false, message, code?, errors? }`. Common errors for every endpoint with an ID: **400** `VALIDATION_FAILED` (invalid ID or input), **404** (not found).

## 14.1 System

| Method | Endpoint | Purpose | Notes |
| --- | --- | --- | --- |
| GET | `/health` | Backend health | `{ success: true, message: "TestPilot AI backend is running" }` |
| GET | `/gemini/status` | Gemini configuration | `data: { configured, model, timeoutSeconds }` – never the key |
| POST | `/gemini/test` | Small live test call to Gemini | 503 if no key; Gemini errors mapped to safe messages |
| GET | `/github/status` | `tokenConfigured` and the current GitHub rate limit | Token never returned |
| POST | `/github/verify` | Verify a repository URL | Body `{ url }`; returns repository details and whether a project already uses it |
| GET | `/execution/status` | Browser, timeouts, supported targets, run in progress | |
| GET | `/dashboard?projectId=` | Dashboard statistics and activity | 404 unknown project, 400 invalid ID |

## 14.2 Projects and documents

| Method | Endpoint | Purpose | Request | Errors |
| --- | --- | --- | --- | --- |
| GET | `/projects` | List projects | – | – |
| POST | `/projects` | Create project | `{ name (3–80), githubUrl, applicationUrl, description? (≤500) }` | 400 validation or `UNSAFE_URL`, 409 duplicate repository, 429 GitHub rate limit |
| GET | `/projects/:id` | Project with repository analysis | – | 404 |
| DELETE | `/projects/:id` | Delete project, its data and files | – | 404 |
| GET | `/projects/:id/documents` | List documents | – | 404 |
| POST | `/projects/:id/documents` | Upload documents | multipart field `files` (max 5, 10 MB each, PDF/TXT/MD) | 400 no files / rejected type or content, 409 limit reached or duplicate name, 413 too large |
| GET | `/projects/:id/documents/:documentId/text` | Extracted text | – | 404 |
| DELETE | `/projects/:id/documents/:documentId` | Delete document | – | 404 |

## 14.3 AI generation and test cases

| Method | Endpoint | Purpose | Request | Errors |
| --- | --- | --- | --- | --- |
| POST | `/projects/:id/analyze` | Preview the AI context summary | – | 404 |
| POST | `/projects/:id/test-cases/generate` | Generate with Gemini | `{ count?: 1–30 (default 10), categories?: [...] }` | 409 in progress, 413 context too large, 429/503/502 Gemini |
| GET | `/projects/:id/test-cases` | Test cases of a project, plus `counts` by review status | query `generationId, category, priority, status, search` | 404 |
| GET | `/projects/:id/test-generations` | Generation history | – | 404 |
| GET | `/test-generations/:generationId` | One generation | – | 404 |
| GET | `/test-cases` | All test cases with filters | query `projectId, generationId, category, priority, status, search` | 400 |
| GET | `/test-cases/counts` | Counts by review status (all projects) | – | – |
| GET | `/test-cases/:testCaseId` | One test case | – | 404 |
| PATCH | `/test-cases/:testCaseId` | Edit (status returns to Pending) | `{ projectId?, title?, module?, description?, category?, priority?, preconditions?, testSteps?, testData?, expectedResult? }` | 400, 404 |
| POST | `/test-cases/:testCaseId/approve` | Approve | `{ projectId? }` (guards against wrong project) | 409 already approved / changed meanwhile |
| POST | `/test-cases/:testCaseId/reject` | Reject | `{ projectId? }` | 409 |

## 14.4 Execution, results and reports

| Method | Endpoint | Purpose | Request | Errors |
| --- | --- | --- | --- | --- |
| GET | `/projects/:id/test-runs/plan` | Execution plan for approved test cases | – | 404 |
| GET | `/projects/:id/test-runs/compatibility` | Automation support for every test case | – | 404 |
| GET | `/projects/:id/test-runs` | Runs of a project | – | 404 |
| POST | `/projects/:id/test-runs` | Start a run (202) | `{ testCaseIds?: number[], includeNotApproved?: boolean }` | 400 test cases not approved or no approved test cases, 409 run in progress, 422 target not supported or not reachable |
| GET | `/test-runs?projectId=` | Runs (newest first, up to 500) | – | 400 |
| GET | `/test-runs/:runId` | Run with all results | – | 404 |
| POST | `/test-runs/:runId/cancel` | Request cancellation | – | 409 already finished |
| GET | `/test-runs/:runId/report?format=` | Download report (`pdf`, `xlsx`, `csv`) | – | 409 still running |
| GET | `/test-results/latest?projectId=` | Latest result per test case | – | 400 |
| GET | `/test-results/:resultId` | One result with logs and its test case | – | 404 |
| GET | `/test-results/:resultId/screenshot` | Failure screenshot (PNG) | – | 404 |

## 14.5 Example (values are illustrative)

```http
POST /api/projects/2/test-runs
Content-Type: application/json

{ "testCaseIds": [6] }
```

```json
{
  "success": true,
  "message": "Test run started",
  "data": { "id": 16, "projectId": 2, "status": "running", "total": 1,
            "passed": 0, "failed": 0, "blocked": 0, "skipped": 0, "...": "..." }
}
```

# 15. Security and Limitations

## 15.1 Security measures

| Area | Protection |
| --- | --- |
| Secrets | `GEMINI_API_KEY` and `GITHUB_TOKEN` live only in `server/.env` (ignored by Git); never returned by the API, logged, stored in SQLite or bundled in the frontend |
| CORS | Only `CLIENT_URL` may call the API from a browser |
| Input validation | Zod on every route; JSON body limit 1 MB; strict ID formats |
| SSRF | `networkSafety.js` blocks private, loopback, link-local/metadata, CGNAT, multicast and reserved IPv4/IPv6 targets, including after DNS resolution; the GitHub client (`safeHttp.js`) re-validates redirects, limits size and time, and drops the Authorization header when the host changes |
| Uploads | In-memory parsing, extension **and** content checks (executables, archives and disguised files rejected), random stored names, path-traversal-safe |
| AI | Untrusted context is fenced and neutralised; output is JSON-parsed and validated, never executed; steps may not contain code |
| Browser execution | Isolated context per test; requests to other origins aborted; downloads and service workers disabled; target URL re-checked before every run; no CAPTCHA solving; no real purchases |
| Errors | Central handler; no stack traces, SQL or paths in responses |
| Reports | CSV formula-injection guard; screenshots served only through the API |
| Database | Prepared statements only; foreign keys; WAL; migrations never drop data |

## 15.2 Limitations

- **No authentication**: intended for local, single-user use; anyone who can reach the backend port can use it.
- **Automation coverage**: generic checks verify loading, layout, navigation, sign-in forms and similar; application-specific behaviour needs a dedicated adapter, otherwise it is reported as Blocked.
- **Chromium only**; runs are sequential (one run at a time).
- **Web only**: Android or iOS app features cannot be tested; for a website that only describes an app, such test cases stay Blocked.
- **AI quality** depends on the requirements provided; generated test cases must be reviewed.
- **GitHub without a token** is limited to 60 requests per hour.
- **SQLite** suits a single local instance; there is no multi-user or cloud deployment.
- The header search and the user menu are placeholders.

# 16. Future Scope

The following items are **not implemented**; they are realistic next steps:

1. **User authentication and roles** (tester, reviewer, admin) with per-user projects.
2. **More automation adapters** and a reviewed way to add scenarios per application (forms, calculators, search results, signed-in flows with securely stored test credentials).
3. **Android application testing** (for example with an emulator and a mobile automation framework).
4. **Advanced AI test planning**: mapping requirements to coverage, risk-based prioritisation, AI-assisted scenario suggestions that still require human review.
5. **Scheduled and repeated runs** with notifications.
6. **CI/CD integration** (run approved suites on every deployment and publish reports).
7. **Cross-browser runs** (Firefox, WebKit) and parallel execution.
8. **Advanced analytics**: flaky-test detection, trends per module, comparisons between runs.
9. **Cloud deployment** with a server database (for example PostgreSQL) and object storage for screenshots and reports.

# 17. Conclusion

TestPilot AI demonstrates a complete, working pipeline from requirements to verified test results. It uses Google Gemini where AI is strongest – drafting structured test ideas from documents and code structure – and keeps people in control of what is accepted. Execution is deliberately conservative: approved test cases are matched to reviewed Playwright scenarios that run in isolated Chromium contexts locked to the project's own website, and a test passes only when its expected behaviour was actually observed. Everything that cannot be verified is reported as Blocked with a concrete reason instead of being hidden.

The application is built on a modern JavaScript stack (React 19, Vite 8, Tailwind CSS 4, Express 5, SQLite, Playwright and the Gemini SDK), validated by 102 automated backend tests and real browser runs, and backed by one consistent SQLite database that feeds the dashboard, run history and PDF, Excel and CSV reports. Its security design (secret handling, SSRF protection, prompt-injection defences and origin-locked execution) makes it a solid foundation. With authentication, more adapters, mobile testing and CI/CD integration it can grow from a local project into a team testing platform.
