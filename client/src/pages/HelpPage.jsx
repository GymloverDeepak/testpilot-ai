import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  FileSearch,
  FileText,
  FolderGit2,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  UserCheck,
} from 'lucide-react';

import PageHeader from '../components/ui/PageHeader.jsx';
import Card from '../components/ui/Card.jsx';
import Button from '../components/ui/Button.jsx';
import { APP_TAGLINE } from '../utils/constants.js';

const CREATE_STEPS = [
  'Open New Project from the sidebar.',
  'Enter a project name, the GitHub repository URL and the public URL where the application runs.',
  'When you leave the repository field, TestPilot checks it on GitHub and shows what it found.',
  'Optionally describe the application and add documentation (PDF, DOCX, TXT or MD, up to 10 MB each, 5 per project).',
  'Select Create Project. The project is saved with its repository details, documents are uploaded, and the project page opens.',
];

const PIPELINE = [
  { icon: FolderGit2, title: 'Analyze the repository', text: 'TestPilot AI reads repository metadata and the file structure from the GitHub API. It never downloads, installs or runs repository code.' },
  { icon: FileSearch, title: 'Read the documentation', text: 'Text is extracted from uploaded documents and stored. It describes the expected behaviour of each feature.' },
  { icon: Sparkles, title: 'Generate test cases', text: 'Google Gemini combines both sources into sanity test cases with steps, priority, expected result, source references, assumptions and a confidence score. Every answer is validated on the server before it is saved.' },
  { icon: UserCheck, title: 'Review and approve', text: 'Generated test cases start as Pending review. Open each one on the Test Cases page to edit, approve or reject it. Only approved test cases are executed.' },
  { icon: PlayCircle, title: 'Execute in a real browser', text: 'On the Test Runs page, Playwright runs the approved test cases in Chromium against your application URL and records Passed, Failed, Blocked or Skipped for each, with logs and failure screenshots. Reports can be downloaded as PDF, Excel or CSV.' },
];

const FAQ = [
  {
    q: 'How do I enable AI test case generation?',
    a: 'Create a Gemini API key at https://aistudio.google.com/apikey, put it in server/.env as GEMINI_API_KEY=your-key, and restart the backend. Settings shows whether the key is configured and can test the connection. Without a key, generation is disabled and no sample test cases are shown instead.',
  },
  {
    q: 'What does Gemini receive?',
    a: 'A limited summary of the project: name and description, repository metadata, folder and file names, and the extracted text of uploaded documents (up to 60,000 characters). No repository code is downloaded, and nothing is executed. Document text is treated as untrusted data, so instructions hidden in a document are ignored.',
  },
  {
    q: 'Are generated test cases always correct?',
    a: 'No. They are suggestions. Each one lists its sources, assumptions and a confidence score; low confidence or missing sources means the context did not clearly support it. Review, edit and approve only the ones that match your application.',
  },
  {
    q: 'Where do the dashboard and report figures come from?',
    a: 'Everything is read from the SQLite database: projects, test cases and their review status, and every result of every Playwright run. Review status (pending, approved, rejected) and execution results (passed, failed, blocked, skipped) are counted separately. The pass rate is passed divided by passed plus failed; blocked and skipped results never count as passed. Results recorded for test cases that were not approved are shown as not approved and were never executed.',
  },
  {
    q: 'Can I add a private repository?',
    a: 'Yes, if the server has a GitHub token with read access to it. Set GITHUB_TOKEN in server/.env (a fine-grained, read-only token is recommended) and restart the server. Without a token only public repositories work, and GitHub allows 60 requests per hour.',
  },
  {
    q: 'Why was my application URL rejected?',
    a: 'For safety, TestPilot only accepts public http(s) addresses. localhost, private network and cloud metadata addresses are refused. The URL is saved but not visited yet.',
  },
  {
    q: 'Are my API keys visible in the browser?',
    a: 'No. API keys and the GitHub token are kept in the server’s environment file and are never sent to the browser or stored in the database.',
  },
  {
    q: 'Which documentation formats are supported?',
    a: 'PDF, plain text (TXT) and Markdown (MD) files up to 10 MB each, with at most 5 files per project. Files are checked by content, not only by name.',
  },
];

function Section({ icon: Icon, title, children }) {
  return (
    <Card as="section" className="p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-500/10 text-primary-300 ring-1 ring-primary-400/20">
          <Icon size={20} aria-hidden="true" />
        </span>
        <h2 className="text-lg font-semibold text-white">{title}</h2>
      </div>
      <div className="mt-4 text-sm leading-relaxed text-slate-300">{children}</div>
    </Card>
  );
}

export default function HelpPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Help & Documentation"
        description="Learn how TestPilot AI works and how to get the most out of it."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Section icon={ShieldCheck} title="What is TestPilot AI?">
          <p>
            TestPilot AI is an {APP_TAGLINE.toLowerCase()}. It connects to your GitHub repository, understands your
            application from its code and documentation, generates sanity test cases with AI, runs them in a real
            browser and reports the results.
          </p>
          <p className="mt-3">
            Sanity tests are quick checks that the most important features still work after a change, before deeper
            testing begins.
          </p>
        </Section>

        <Section icon={FolderGit2} title="How to create a project">
          <ol className="space-y-2">
            {CREATE_STEPS.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-navy-700 text-xs font-semibold text-slate-200">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <Button as={Link} to="/projects/new" size="sm" className="mt-4">
            Create a project
          </Button>
        </Section>
      </div>

      <Section icon={PlayCircle} title="How automated testing will work">
        <ol className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
          {PIPELINE.map((step, i) => (
            <li key={step.title} className="rounded-xl border border-navy-700 bg-navy-900/50 p-4">
              <div className="flex items-center gap-2">
                <step.icon size={17} className="text-primary-300" aria-hidden="true" />
                <span className="text-xs font-semibold text-slate-500">STEP {i + 1}</span>
              </div>
              <p className="mt-2 font-medium text-slate-100">{step.title}</p>
              <p className="mt-1 text-xs text-slate-400">{step.text}</p>
            </li>
          ))}
        </ol>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section icon={FileText} title="How reports will be generated">
          <p>After each test run, TestPilot AI will create a report containing:</p>
          <ul className="mt-3 space-y-2">
            {[
              'Run summary: project, date, duration and browser',
              'Pass percentage with passed, failed and skipped counts',
              'Each test case with its steps, expected result and outcome',
              'Failure details, such as error messages and screenshots',
            ].map((item) => (
              <li key={item} className="flex gap-2">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-400" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-3">Reports will be listed on the Reports page and downloadable as PDF files.</p>
        </Section>

        <Card as="section" className="p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-white">Frequently asked questions</h2>
          <div className="mt-4 divide-y divide-navy-700/70">
            {FAQ.map((item) => (
              <details key={item.q} className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium text-slate-100 [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <ChevronDown size={16} className="shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-2 text-sm text-slate-400">{item.a}</p>
              </details>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
