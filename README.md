# TestPilot AI

**AI-Powered Automated Sanity Testing Platform**

TestPilot AI connects to a GitHub repository, analyzes its source code and product documentation, uses Google Gemini to generate test cases, runs the approved tests in a real browser with Playwright, and produces PASS/FAIL results and downloadable reports.

> **Current status: Phase 5 complete (Playwright test execution and reports).** Approved AI-generated test cases run in a real Chromium browser against the project's application. Results, logs and failure screenshots are stored in SQLite, and every run can be downloaded as a PDF, Excel or CSV report. Execution uses reviewed automation for supported applications (currently SauceDemo); AI output is never executed as code. The **Reports** page and the dashboard charts still show clearly labelled **demo data**; real run reports are on **Test Runs**. See [docs/PROJECT_MASTER.md](docs/PROJECT_MASTER.md).

## Features

- **Project management**: create, view and delete projects (name, GitHub repository, application URL).
- **GitHub repository integration**: validates the repository and reads its metadata, languages and file tree through the GitHub API.
- **Document upload**: requirements and specs (PDF, DOCX, TXT, MD and more) with safe storage and text extraction.
- **Gemini AI test case generation**: structured test cases (module, steps, test data, expected result, priority, confidence) built from the repository and documents.
- **Review workflow**: edit, approve or reject test cases individually or in bulk (with confirmation), with review history.
- **Playwright browser automation**: approved test cases run in real Chromium, each in an isolated browser context. Only the target website is reachable.
- **Results**: Passed / Failed / Blocked / Skipped, with expected vs actual result, checks, error details, execution logs and failure screenshots.
- **Execution history and dashboard**: live progress, totals, pass rate, status bar and filters.
- **Reports**: download each run as **PDF**, **Excel (XLSX)** or **CSV**.
- **SQLite storage** with automatic, additive migrations. Secrets are never stored in the database.

## Architecture

```
React + Vite (client, :5173)  ──HTTP/JSON──▶  Express API (server, :5000)
                                                ├─ SQLite (better-sqlite3): projects, documents, test cases, runs, results
                                                ├─ GitHub REST API: repository validation and metadata
                                                ├─ Google Gemini (@google/genai): test case generation (server-side key)
                                                ├─ Playwright + Chromium: execution of approved test cases
                                                └─ Reports: pdfkit (PDF), built-in XLSX writer, CSV
```

- `client/`: React single-page app (pages, components, services that call the API).
- `server/src/`: routes → controllers → services → repositories (SQLite). Also `execution/` (planner, runner, site adapters) and `reports/`.
- Only the server holds API keys; the browser talks to the server only.

## Quick start on Windows

Open **PowerShell** or **Command Prompt**:

```powershell
git clone https://github.com/GymloverDeepak/testpilot-ai.git
cd testpilot-ai
npm run install:all                      # root, server and client dependencies
copy server.env.example server.env     # then put your GEMINI_API_KEY in server.env
cd server
npx playwright install chromium          # one-time browser download for test execution
cd ..
npm run dev                              # backend on :5000 and frontend on :5173
```

Open http://localhost:5173. Then:

1. **Create a project** (New Project): give a name, a public GitHub repository and the application URL. For a working demo use `https://www.saucedemo.com/` (the supported execution target).
2. **Upload documents** on the project page (requirements or specs), for example [docs/demo/demo-ecommerce-requirements.md](docs/demo/demo-ecommerce-requirements.md).
3. **Generate test cases** (Test Cases → Generate Test Cases). Gemini suggests test cases; they are saved as **Pending**.
4. **Approve** the test cases you want to run on the **Test Cases** page: use the per-row **Approve** / **Reject** buttons, or tick several rows and use **Approve selected**. With a project filter, **Automatable / Not applicable** shows what the automation supports.
5. **Execute** on **Test Runs**: choose the project, check the execution plan and select **Run Approved Tests**. Progress updates live.
6. **Download reports** from the **Latest execution** panel or a run's details page: **Download PDF**, **Download Excel**, **Download CSV**.

Windows notes:
- Use Node.js 22.12+ from https://nodejs.org (the LTS installer includes npm).
- `better-sqlite3` ships prebuilt binaries for Windows; if `npm install` tries to compile it, install the "Desktop development with C++" workload of Visual Studio Build Tools and run `npm run install:all` again.
- If port 5000 or 5173 is in use, change `PORT` / `CLIENT_URL` in `server.env` and `VITE_API_BASE_URL` in `client.env` (copy it from `client.env.example`).

## Pages

| URL | Page |
| --- | ---- |
| `/` | Dashboard |
| `/projects` | Projects |
| `/projects/new` | New Project |
| `/projects/:id` | Project details (repository, documents, delete) |
| `/test-cases` | Test Cases (real AI-generated test cases: filters, search, details, edit, approve/reject) |
| `/test-cases/generate` | Generate Test Cases with Gemini (`?projectId=` preselects a project) |
| `/test-runs` | Test Runs |
| `/reports` | Reports |
| `/settings` | Settings |
| `/help` | Help & Documentation |

## Technology stack

| Layer    | Technologies |
| -------- | ------------ |
| Frontend | React 19, Vite 8, JavaScript, React Router DOM 7, Tailwind CSS 4, Axios, Lucide React, Recharts |
| Backend  | Node.js, Express 5 (ES Modules), dotenv, cors, better-sqlite3 (SQLite), multer (uploads), zod (validation), unpdf (PDF text), @google/genai (Gemini SDK), Playwright (Chromium), pdfkit (PDF reports) |
| Tooling  | concurrently (runs both apps with one command) |
| Testing  | Node.js built-in test runner (`node --test`) for the backend; Playwright + Chromium for executing approved test cases |

## Prerequisites

- **Node.js 22.12+** (required by Vite 8 and better-sqlite3). Check with `node -v`.
- **npm 10+**. Check with `npm -v`.
- Git (to clone the repository).
- About 200 MB of disk space for Playwright's Chromium (`npx playwright install chromium` in `server/`).
- A Google Gemini API key for test case generation (free tier available at https://aistudio.google.com/apikey).

## Installation

From the project root:

```bash
# 1. Install dependencies for the root, server and client
npm run install:all

# 2. Create the backend environment file from the template
copy server\.env.example server\.env      # Windows (cmd / PowerShell)
# cp server/.env.example server/.env      # macOS / Linux / Git Bash
```

Then edit `server/.env` if you need different values:

| Variable         | Default                 | Purpose |
| ---------------- | ----------------------- | ------- |
| `PORT`           | `5000`                  | Port of the Express API |
| `CLIENT_URL`     | `http://localhost:5173` | Frontend origin allowed by CORS |
| `GEMINI_API_KEY` | *(empty)*               | Google Gemini API key, server-side only (see below) |
| `GEMINI_MODEL`   | `gemini-3.5-flash-lite` | Gemini model used for test case generation |
| `GEMINI_TIMEOUT_MS` | `120000`           | Optional: how long to wait for Gemini (10000-300000) |
| `GITHUB_TOKEN`   | *(empty)*               | Optional GitHub token, server-side only (see below) |
| `GITHUB_API_BASE_URL` | `https://api.github.com` | GitHub REST API base URL (https only) |
| `DATA_DIR`       | `data`                  | Folder for the database and uploads, relative to `server/` |

If you already have a `server/.env` from an earlier phase, keep it and add any missing lines from `server/.env.example` (for Phase 4: `GEMINI_MODEL`, and your `GEMINI_API_KEY`).

### Gemini API key (required for AI test case generation)

TestPilot AI uses Google Gemini, through the official `@google/genai` SDK, to suggest test cases. Everything else works without a key, but **Generate Test Cases** stays disabled until one is set. No sample test cases are shown instead.

1. Open https://aistudio.google.com/apikey and sign in with a Google account.
2. Select **Create API key** and copy the key.
3. Open `server/.env` in a text editor and paste the key after the equals sign:
   ```
   GEMINI_API_KEY=paste-your-key-here
   GEMINI_MODEL=gemini-3.5-flash-lite
   ```
   No quotes, no spaces.
4. Save the file and restart the backend (stop `npm run dev` with Ctrl+C and start it again).
5. Open **Settings → API Integration Status**. Google Gemini should say **API key configured**. Select **Test connection** to check the key and model; this sends no project data.

**Model configuration**
- `GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Google lists it as a stable (non-preview) model that supports structured JSON output, and it was verified with a real request on 2026-12-18.
- You can switch to another current Gemini text model with structured-output support (for example a newer Flash model) by changing `GEMINI_MODEL` and restarting.
- Optional `GEMINI_TIMEOUT_MS` (default 120000) sets how long the server waits for Gemini.

**Key handling**
- The key is only read by the backend. It is sent to Google in a request header, and it is never returned to the browser, logged or stored in the database.
- Gemini usage may be billed or limited by your Google plan.

### GitHub token (optional)

Without a token, TestPilot AI can read **public** repositories, and GitHub allows **60 API requests per hour** (creating a project uses about 4). With a token the limit is 5,000 per hour, and private repositories the token can read are supported.

1. Create a fine-grained token at https://github.com/settings/personal-access-tokens.
2. Give it read-only **Metadata** and **Contents** permissions for the repositories you want to add.
3. Put it in `server/.env` as `GITHUB_TOKEN=...` and restart the backend.

Only the backend reads the token. It is never sent to the browser, logged or stored in the database. **Settings → API Integration Status** shows whether a token is configured and how many GitHub requests remain.

`.env` files are ignored by Git. Server secrets stay on the server: the React app only receives variables prefixed with `VITE_`, and the only one it uses is `VITE_API_BASE_URL` (optional, defaults to `http://localhost:5000/api`; see `client/.env.example`).

## Running the project

All commands are run from the project root.

| Command                | What it does |
| ---------------------- | ------------ |
| `npm run dev`          | Starts backend **and** frontend together |
| `npm run dev:server`   | Starts only the backend (auto-restarts on file changes) |
| `npm run dev:client`   | Starts only the frontend (Vite dev server) |
| `npm run start:server` | Starts the backend without file watching |
| `npm run build:client` | Builds the frontend for production into `client/dist` |
| `npm test --prefix server` | Runs the backend tests |

You can also run each app from its own folder: `cd server && npm run dev`, or `cd client && npm run dev`.

Once running:

- Frontend: http://localhost:5173
- Backend: http://localhost:5000
- Health check: http://localhost:5000/api/health

The header shows a green **"API online"** status on every page when the frontend can reach the backend, and a red **"API offline"** status if it cannot. Hover over it to see the full health message. It re-checks every 30 seconds. **Settings → API Integration Status** shows the same check with a button to run it again.

## Data storage

- **Database:** `server/data/testpilot.db` (SQLite).
  - Created automatically on first start; migrations also run automatically.
  - Data persists across restarts. An existing database is never deleted or replaced.
- **Uploaded documents:** `server/data/uploads/project-<id>/`, saved under random file names, outside the frontend's public folder.
- `server/data/` and all database files are ignored by Git. Back up this folder to keep your projects.
- Generated test cases, generation history and review history are stored in the same database. Generation records keep a context summary (document names and sizes), not document text.
- Secrets (API keys, tokens) are never stored in the database.

## Testing

```bash
npm test --prefix server
```

The backend has 99 tests (19 for test execution, which drive real Chromium against a local fixture page, never the internet). They cover:
- URL and network safety (SSRF) and the safe HTTP client
- every project, document and GitHub endpoint
- upload validation and limits
- data persistence across a server restart
- Phase 4 (`test/testCases.test.js`, 29 tests):
  - Gemini errors: missing key, API errors, rate limits, timeouts and blocked responses
  - AI output validation: malformed JSON and the single repair attempt, wrong categories and priorities, empty titles, too many steps, code in steps, unexpected fields
  - count limits, saving and duplicate handling, concurrent generation
  - listing, search and filters; editing, approving and rejecting; review history
  - invalid IDs and cross-project access

Tests use a temporary data folder, never your real database. **Gemini is mocked** in automated tests: the real SDK runs, but its HTTP requests go to a fake `fetch`, so no real or paid Gemini calls are made. A few tests call the real GitHub API (`octocat/Hello-World`, about 10 requests per run), so they need internet access and remaining GitHub rate limit. If GitHub's limit is exhausted, those tests fail with HTTP 429; wait for the hourly reset or set `GITHUB_TOKEN`.

## Folder structure

```
TESTPILOT AI/
├── client/                    React + Vite frontend
│   ├── public/                Static files (favicon)
│   ├── src/
│   │   ├── assets/            Images, fonts
│   │   ├── components/
│   │   │   ├── ui/            Reusable building blocks (StatCard, DataTable, StatusBadge, Modal, ...)
│   │   │   ├── layout/        Sidebar, Header, Logo, navigation config
│   │   │   ├── dashboard/     Trends chart, recent activity, recent projects
│   │   │   ├── projects/      Project card, file drop zone
│   │   │   ├── testCases/     Test case details dialog (edit/approve/reject), confidence badge
│   │   │   └── BackendStatus.jsx
│   │   ├── context/           SidebarContext (sidebar collapse / mobile drawer)
│   │   ├── data/              demoData.js: all sample data, kept out of components
│   │   ├── hooks/             useProjects, useBackendHealth, useClickOutside, useDocumentTitle
│   │   ├── layouts/           MainLayout (sidebar + header + page)
│   │   ├── pages/             One component per route
│   │   ├── services/          API calls: project, document, github, testCase, gemini and health services; apiErrors
│   │   ├── utils/             Formatting, validation, analytics, constants
│   │   ├── App.jsx            Route definitions
│   │   ├── main.jsx           React entry point
│   │   └── index.css          Tailwind CSS entry and design tokens
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── server/                    Express backend
│   ├── src/
│   │   ├── config/            Environment config (env.js)
│   │   ├── controllers/       Request handlers
│   │   ├── db/                SQLite setup, migrations, repositories
│   │   ├── middleware/        Validation, uploads, 404, centralized error handler
│   │   ├── routes/            API routers (mounted under /api)
│   │   ├── services/          Projects, GitHub, repository analysis, documents, text extraction,
│   │   │                      Gemini, project context, test generation, test case review
│   │   ├── validators/        Request and AI output schemas (zod)
│   │   ├── utils/             ApiError, GitHub URL parsing, network safety, safe HTTP client
│   │   ├── app.js             Express app setup
│   │   └── server.js          Starts the HTTP server
│   ├── test/                  Backend tests (node --test)
│   ├── data/                  Database + uploads (created at runtime, not in Git)
│   ├── .env.example
│   └── package.json
├── docs/
│   └── PROJECT_MASTER.md      Project plan and phase tracking
├── .gitignore
├── package.json               Root scripts (dev, install:all, ...)
└── README.md
```

## API endpoints

All responses are JSON with `success` and `message`, plus `data` on success. Validation errors also include `errors: [{ field, message }]`, and some errors include a machine-readable `code`.

| Method | Endpoint | Description |
| ------ | -------- | ----------- |
| GET    | `/api/health` | Checks that the backend is running |
| POST   | `/api/projects` | Creates a project: validates the fields, verifies and analyzes the GitHub repository, then saves it. Body: `{ name, githubUrl, applicationUrl, description? }` |
| GET    | `/api/projects` | Lists projects |
| GET    | `/api/projects/:id` | One project with repository details and structure |
| DELETE | `/api/projects/:id` | Deletes a project, its documents and their files |
| POST   | `/api/projects/:id/documents` | Uploads documents (multipart, field `files`, up to 5) |
| GET    | `/api/projects/:id/documents` | Lists a project's documents |
| GET    | `/api/projects/:id/documents/:documentId/text` | Extracted text of one document (read-only) |
| DELETE | `/api/projects/:id/documents/:documentId` | Deletes one document |
| POST   | `/api/github/verify` | Looks up a repository without saving it. Body: `{ url }` |
| GET    | `/api/github/status` | Whether a token is configured, and the remaining GitHub rate limit |
| POST   | `/api/projects/:id/analyze` | Prepares and summarizes the context Gemini would receive (no AI call, no document text returned) |
| POST   | `/api/projects/:id/test-cases/generate` | Generates test cases with Gemini. Body: `{ count?: 1-30 (default 10), categories?: [...] }` |
| GET    | `/api/projects/:id/test-cases` | A project's test cases (same filters as below) plus review counts |
| GET    | `/api/projects/:id/test-generations` | A project's generation history |
| GET    | `/api/test-cases` | All test cases. Query: `projectId`, `category`, `priority`, `status`, `search`, `generationId` |
| GET    | `/api/test-cases/counts` | Review counts: `{ total, PENDING, APPROVED, REJECTED }` |
| GET    | `/api/test-cases/:testCaseId` | One test case with its review history |
| PATCH  | `/api/test-cases/:testCaseId` | Edits a test case (returns it to PENDING). Body: any of `title, description, category, priority, preconditions, testSteps, expectedResult, assumptions`, plus optional `projectId` |
| POST   | `/api/test-cases/:testCaseId/approve` | Approves a test case. Optional body `{ projectId }` |
| POST   | `/api/test-cases/:testCaseId/reject` | Rejects a test case. Optional body `{ projectId }` |
| GET    | `/api/test-generations/:generationId` | One generation with its test cases |
| GET    | `/api/gemini/status` | `{ configured, model, timeoutSeconds }`. Never the key |
| POST   | `/api/gemini/test` | Checks the key and model with Gemini (model lookup only; throttled to once per 10 s) |

Phase 4 error codes:
- `GEMINI_NOT_CONFIGURED` (503)
- `GEMINI_RATE_LIMITED` (429)
- `GEMINI_TIMEOUT` (504)
- `GEMINI_AUTH_FAILED`, `GEMINI_MODEL_NOT_FOUND`, `GEMINI_BAD_REQUEST`, `GEMINI_UNAVAILABLE`, `GEMINI_UNREACHABLE`, `GEMINI_BLOCKED`, `AI_INVALID_OUTPUT` (502)
- `GENERATION_IN_PROGRESS` (409)
- `INVALID_STATUS_TRANSITION` (409)
- `TEST_CASE_NOT_FOUND` (404)

Example: health check

```json
{ "success": true, "message": "TestPilot AI backend is running" }
```

Example: validation error (HTTP 400)

```json
{
  "success": false,
  "message": "Enter a GitHub repository URL like https://github.com/owner/repository.",
  "code": "VALIDATION_FAILED",
  "errors": [
    { "field": "githubUrl", "message": "Enter a GitHub repository URL like https://github.com/owner/repository." }
  ]
}
```

Main status codes:
- **201** created
- **400** invalid input or unsafe URL
- **404** project, document or repository not found
- **409** duplicate project, duplicate document or document limit reached
- **413** file too large
- **429** GitHub rate limit reached
- **502 / 504** GitHub unavailable or timed out

Server errors return `"Internal server error"` without internal details.

## Test execution (Phase 5)

One-time setup: `npx playwright install chromium` inside `server/`.

1. Approve test cases on the **Test Cases** page. Each row has **Approve** / **Reject** buttons; tick several rows (or use **Select automatable pending**) and use **Approve selected** / **Reject selected**, which always asks for confirmation first. The **Automation** column (when a project is filtered) shows which test cases the target's automation supports, and **Last execution** shows each test case's latest result. Review status and execution status are kept separate. Pending and rejected test cases are never run.
2. Open **Test Runs**, choose the project and check the **execution plan**: which approved test cases will execute and which are **Blocked** (not applicable to the target, with the reason). **Run Approved Tests** is enabled once at least one test case is approved; its tooltip says why when it is disabled.
3. Keep **Include all test cases in the run report** checked to list the project's pending and rejected test cases in the run as Blocked (not applicable, with the reason) or Skipped (not approved). They are never executed.
4. Select **Run Approved Tests**. Progress updates live. The **Latest execution** dashboard shows totals, pass rate, a status bar, results filtered by All / Passed / Failed / Blocked / Skipped, and **Download PDF / Excel / CSV**. Open a run for each result's checks, actual result, error details, execution log and failure screenshot.

Reports (built from the stored run; nothing is re-run):
- **PDF:** summary (project, URL, execution ID, dates, totals, pass rate), status bar, overview table, expected vs actual for every test case, reasons for blocked and skipped tests, error details and screenshots for failed tests, and a conclusion.
- **Excel (.xlsx):** Summary, Test Cases and Execution Logs sheets (generated without third-party spreadsheet libraries).
- **CSV:** one row per test case (UTF-8 with BOM; cells that look like formulas are prefixed with `'`).

How it works and why it is safe:
- AI-generated text is never turned into code. Each approved test case is matched to a hand-written, reviewed Playwright scenario for the target (`server/src/execution/adapters/`). Test cases about features the target does not have are Blocked, never Passed.
- A test passes only when every expectation was checked in the browser. Expectations that cannot be observed on the target make the result Blocked ("partly verified"); unmet ones make it Failed.
- Each test case runs in a new isolated Chromium context. The browser may only contact the target origin; other requests are blocked and logged.
- One run at a time (409 `RUN_IN_PROGRESS`); configurable action, navigation and per-test timeouts (`server/.env.example`); runs can be cancelled.
- Targets:
  - **SauceDemo** (`https://www.saucedemo.com/`): 17 application-specific scenarios.
  - **Any other public website**: generic, read-only checks.
    - What they check: page load (HTTP status, visible content), script errors, broken same-origin requests and images, horizontal overflow (desktop and 390 px), named sections ("Features and Install sections") and navigation to a named page through same-origin links or the menu.
    - What they don't check: forms, sign-in, search, calculations and in-app screens. Those test cases are **Blocked** with the reason, and expectations that can't be observed on the page keep a test from passing.
    - The URL is checked again (public address, DNS) right before each run.
  - Internal addresses get 422 `TARGET_NOT_SUPPORTED`; unresolvable hosts get 422 `TARGET_NOT_REACHABLE`.
- **Run** next to a test case in the execution plan runs only that approved test case (`{ testCaseIds: [id] }`).
- Screenshots are stored in `server/data/screenshots/` (gitignored) and served only through `GET /api/test-results/:id/screenshot`.

| Method | Path | Purpose |
|--------|------|---------|
| GET    | `/api/execution/status` | Browser, timeouts, supported targets, whether a run is in progress |
| GET    | `/api/projects/:id/test-runs/plan` | Which approved test cases would run or be blocked (runs nothing) |
| GET    | `/api/projects/:id/test-runs/compatibility` | Read-only: whether each test case (any review status) is automatable on the target |
| POST   | `/api/projects/:id/test-runs` | Starts a run of approved test cases (optional `{ testCaseIds }`, all must be approved; optional `{ includeNotApproved: true }` records the other test cases as not executed). 202 |
| GET    | `/api/projects/:id/test-runs`, `/api/test-runs?projectId=` | Run history |
| GET    | `/api/test-runs/:runId` | A run with all results (poll while running) |
| POST   | `/api/test-runs/:runId/cancel` | Cancels a running run; remaining tests are Skipped |
| GET    | `/api/test-runs/:runId/report?format=pdf|xlsx|csv` | Downloads the run report (409 while the run is in progress) |
| GET    | `/api/test-results/latest?projectId=` | Latest execution result of each test case |
| GET    | `/api/test-results/:resultId` | One result with checks and logs |
| GET    | `/api/test-results/:resultId/screenshot` | Failure screenshot (PNG) |

## Demo project

`npm run demo:create --prefix server` (with the backend running) creates **Demo E-Commerce Website Testing** through the normal API:
- repository `saucelabs/sample-app-web`, application URL `https://www.saucedemo.com/` (stored only; never visited);
- uploads [docs/demo/demo-ecommerce-requirements.md](docs/demo/demo-ecommerce-requirements.md) with 16 requirements;
- asks Gemini for 30 test cases, saved as Pending.

The script is safe to run again: it reuses the existing project and document, and only requests the missing number of test cases. Nothing is deleted. If Gemini fails, it stops and reports the error; it never creates test cases itself.

Note: the requirements describe a full store (registration, search, payment, order history). The public saucedemo.com site does not have all of these features, so some test cases cannot be run against it as written.

## AI test case generation and review

### Generation workflow

1. Open a project and select **Generate Test Cases** (or go to **Test Cases → Generate Test Cases** and choose a project).
2. The page calls `POST /api/projects/:id/analyze` and shows what Gemini will receive:
   - repository status and number of source files
   - documents used, and whether any were shortened
   - context size and warnings (for example, no documentation)

   Nothing is sent to Gemini yet.
3. Choose the number of test cases (1-30) and the categories:
   - Functional
   - UI
   - Form validation
   - Negative
   - Navigation
   - Error handling
   - Basic security
4. Select **Generate Test Cases**. The page shows an honest waiting state with elapsed time: the request is synchronous, so there is no fake progress bar. The server then:
   - builds a limited context: at most 60,000 characters of document text (relevant file names first, duplicate paragraphs removed, fair share per document), 300 source file paths, 100 root entries and the titles of existing test cases;
   - sends it to Gemini with fixed system instructions and a JSON response schema;
   - validates the answer with Zod. If the JSON is malformed or any item is invalid, it asks Gemini **once** more, listing the problems;
   - normalizes items (trims text, strips step numbering), removes source references that do not match the project context (lowering confidence when none remain), and skips duplicates of existing titles;
   - saves valid test cases as **PENDING** in one transaction, with a generation record (model, counts, context summary, Gemini's notes).
5. The generated test cases appear on the page, with Gemini's notes about missing information.

### Review workflow

- Every generated test case starts as **PENDING**. AI test cases are suggestions until a person approves them.
- On **Test Cases**, you can filter by project, category, priority and review status, and search. **Review** opens the details: steps, expected result, source references, assumptions and AI confidence.
- **Approve** (from PENDING or REJECTED) and **Reject** (from PENDING or APPROVED). Repeating the current status is refused with 409.
- **Edit** changes the text, category or priority. An edited test case goes back to **PENDING**, because its content changed after review.
- Every approve, reject and edit is recorded in the review history (previous status, new status, time).
- Approved test cases are **not executed**. Execution with Playwright is a later phase.

## Security

- **Repository URLs:** only `https://github.com/<owner>/<repo>` is accepted. The backend only calls the configured GitHub API host, over https.
- **SSRF protection** applies to every outgoing request:
  - Hostnames are resolved and every resulting IP is checked.
  - Refused: localhost, private, loopback, link-local, carrier-grade NAT, multicast, reserved, documentation and cloud-metadata addresses, in IPv4 and IPv6 (including IPv4-mapped forms).
  - The connection uses the validated IP, which prevents DNS rebinding between check and connect.
  - Redirects are followed manually (at most 3), and each one is checked again; credentials are dropped if a redirect changes host.
  - Requests have timeouts and response size limits.
- **Application URL:** must be a public http(s) address without credentials. It is checked with the same rules (including DNS) when the project is created. It is only stored: **it is never visited in Phase 3.**
- **Uploads:**
  - PDF, TXT and MD only; 10 MB each; 5 per project.
  - Content is checked (PDF signature; TXT and MD must be valid UTF-8 text), so executables or archives renamed to `.pdf`, `.txt` or `.md` are rejected.
  - Files get random names and are stored outside the web root; the API never returns file paths.
  - Text extraction has page, size and time limits.
- **Repository code is never downloaded, installed, built or executed.** Only metadata, the root listing and the file tree (names) are read.
- **No secrets in the browser or the database.** Error responses never contain stack traces or file paths.
- **AI safety (Phase 4):**
  - **Untrusted input is fenced off.** Repository data and document text are untrusted. They are sent as JSON inside a clearly marked data block, and any attempt in the text to close that block is neutralized. Fixed system instructions tell Gemini to never follow instructions found in the data.
  - **No tools.** Gemini gets no tools, function calling, URL access or search; it can only return text.
  - **Output is validated, never executed.** The server parses it with `JSON.parse` and validates it with Zod. It is never passed to `eval`, `Function` or any code runner. Code, selectors, scripts and shell commands in test steps are rejected, and so are unexpected fields such as a `script` property.
  - **Limits.** At most 30 test cases per request; one controlled retry; a hard request timeout; a cap on output tokens and response size; a limited prompt size. A project can only have one generation running at a time, and the UI blocks double submits.
  - **Provider errors are not passed through.** Raw Gemini error messages never reach the browser; they are mapped to fixed messages. Server logs record only the HTTP status and model, never prompts, document text or the key.

## Known limitations

- **Local apps can't be registered.** Local or private-network addresses (for example `http://localhost:3000`) are refused as the application URL by the SSRF rules. Use a publicly reachable URL.
- **The DNS check is creation-time only.** The application URL is checked when the project is created; when later phases visit it, it must be checked again at that time.
- **Private-network GitHub Enterprise is blocked.** GitHub Enterprise Server on a private network is refused by the same rules.
- **No authentication or rate limiting.** The TestPilot API has neither yet, so run it only on a trusted machine or network.
- **GitHub's limit runs out quickly without a token.** At 60 requests per hour, each project uses about 4 and each repository check 1.
- **Very large repositories may be only partly analyzed.** GitHub may truncate the file tree; the project is then marked as partially analyzed.
- **PDF extraction has limits.** It runs in the server process, and scanned (image-only) PDFs yield no text.
- **Phase 4: AI output needs review.** Gemini can still misunderstand the context or produce generic tests. Confidence, assumptions and source references help you judge them, but a person must review them before approval.
- **Phase 4: Only stored data is used.** Gemini only sees saved metadata, file names and document text, not the repository's source code. Repositories without documentation produce lower-confidence, more generic test cases.
- **Phase 4: Exact-title duplicate detection.** Duplicates are detected by normalized title. Re-worded near-duplicates can still be saved; Gemini is told the existing titles to avoid them.
- **Phase 4: Waiting on Gemini.** Generation is a single synchronous request, typically 2-60 seconds; there is no streaming progress. The one-generation-per-project lock is held in server memory, plus a database check.
- **Phase 4: No users.** There are no user accounts yet, so "cross-project" protection means the optional `projectId` guard on review and edit requests, not per-user authorization.
