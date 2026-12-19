// PDF test execution report (A4) built with pdfkit from stored run data.
import PDFDocument from 'pdfkit';

const C = {
  navy: '#0F172A',
  ink: '#0F172A',
  text: '#334155',
  muted: '#64748B',
  line: '#E2E8F0',
  soft: '#F8FAFC',
  primary: '#2F7BFF',
  PASSED: '#16A34A',
  FAILED: '#DC2626',
  BLOCKED: '#EA580C',
  SKIPPED: '#6B7280',
  QUEUED: '#6B7280',
  RUNNING: '#2F7BFF',
};
const TINT = { PASSED: '#DCFCE7', FAILED: '#FEE2E2', BLOCKED: '#FFEDD5', SKIPPED: '#F1F5F9', QUEUED: '#F1F5F9', RUNNING: '#DBEAFE' };

// The standard PDF fonts only cover Windows-1252; map common symbols and drop the rest.
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const REPLACE = { '→': '->', '←': '<-', '≥': '>=', '≤': '<=', '≠': '!=', '✓': 'OK', '✔': 'OK', '✗': 'X', '✖': 'X', '×': 'x', '…': '...', ' ': ' ' };
const safe = (value) =>
  [...String(value ?? '')]
    .map((ch) => {
      if (REPLACE[ch] !== undefined) return REPLACE[ch];
      const code = ch.codePointAt(0);
      if (ch === '\n' || ch === '\t') return ch;
      if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff) || CP1252_EXTRA.includes(ch)) return ch;
      return code < 0x20 ? ' ' : '?';
    })
    .join('');

export function buildPdf(data, { formatDateTime, formatDuration }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 48, bottom: 56, left: 40, right: 40 },
      bufferPages: true,
      info: {
        Title: safe(`Test Execution Report - ${data.project.name} - RUN-${data.run.id}`),
        Author: 'TestPilot AI',
        Subject: 'Automated test execution report',
      },
    });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      render(doc, data, { formatDateTime, formatDuration });
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}

function render(doc, data, { formatDateTime, formatDuration }) {
  const { run, summary, project } = data;
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const bottom = () => doc.page.height - doc.page.margins.bottom;
  const ensure = (space) => {
    if (doc.y + space > bottom()) doc.addPage();
  };
  const font = (bold) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica');

  const heading = (text) => {
    ensure(60);
    doc.moveDown(0.6);
    font(true).fontSize(13).fillColor(C.ink).text(safe(text), left, doc.y, { width });
    const y = doc.y + 3;
    doc.moveTo(left, y).lineTo(left + 36, y).lineWidth(2).strokeColor(C.primary).stroke();
    doc.y = y + 9;
  };

  const pill = (status, label, x, y, w = 58) => {
    doc.roundedRect(x, y, w, 15, 7.5).fill(TINT[status] || TINT.SKIPPED);
    font(true).fontSize(7.5).fillColor(C[status] || C.SKIPPED).text(safe(label.toUpperCase()), x, y + 4, { width: w, align: 'center', lineBreak: false });
  };

  // ----- header band with logo -----
  doc.rect(0, 0, doc.page.width, 84).fill(C.navy);
  doc.roundedRect(left, 22, 38, 38, 9).fill(C.primary);
  doc.save().lineWidth(3.4).lineCap('round').lineJoin('round').strokeColor('#FFFFFF');
  doc.moveTo(left + 10.5, 41.5).lineTo(left + 16.5, 47.5).lineTo(left + 28, 34.5).stroke().restore();
  font(true).fontSize(20).fillColor('#FFFFFF').text('TestPilot AI', left + 50, 24, { lineBreak: false });
  font(false).fontSize(10.5).fillColor('#CBD5E1').text('Test Execution Report', left + 50, 48, { lineBreak: false });
  font(true).fontSize(11).fillColor('#FFFFFF').text(`RUN-${run.id}`, left, 26, { width, align: 'right', lineBreak: false });
  font(false).fontSize(8.5).fillColor('#94A3B8').text(safe(`Generated ${formatDateTime(data.generatedAt)}`), left, 44, { width, align: 'right', lineBreak: false });

  // ----- project and run details -----
  doc.y = 104;
  font(true).fontSize(16).fillColor(C.ink).text(safe(project.name), left, doc.y, { width });
  font(false).fontSize(10).fillColor(C.primary).text(safe(project.applicationUrl), { width, link: /^https?:\/\//.test(project.applicationUrl) ? project.applicationUrl : undefined, underline: false });
  doc.moveDown(0.8);

  const meta = [
    ['Execution ID', `RUN-${run.id}`],
    ['Run status', run.status.charAt(0).toUpperCase() + run.status.slice(1)],
    ['Browser', `${run.browser} (Playwright, isolated context per test)`],
    ['Started', formatDateTime(run.startedAt)],
    ['Completed', formatDateTime(run.completedAt) || 'Not finished'],
    ['Duration', formatDuration(run.durationMs) || '-'],
  ];
  const colW = width / 2;
  const metaTop = doc.y;
  meta.forEach(([label, value], i) => {
    const x = left + (i % 2) * colW;
    const y = metaTop + Math.floor(i / 2) * 30;
    font(false).fontSize(8).fillColor(C.muted).text(safe(label.toUpperCase()), x, y, { width: colW - 10, lineBreak: false });
    font(true).fontSize(10).fillColor(C.ink).text(safe(value), x, y + 11, { width: colW - 10, lineBreak: false, ellipsis: true });
  });
  doc.y = metaTop + Math.ceil(meta.length / 2) * 30 + 6;

  // ----- summary tiles -----
  const tiles = [
    ['Total test cases', summary.total, C.primary],
    ['Passed', summary.passed, C.PASSED],
    ['Failed', summary.failed, C.FAILED],
    ['Blocked', summary.blocked, C.BLOCKED],
    ['Skipped', summary.skipped, C.SKIPPED],
    ['Pass rate', `${summary.passRate}%`, C.ink],
  ];
  const gap = 8;
  const tileW = (width - gap * (tiles.length - 1)) / tiles.length;
  const tileY = doc.y + 4;
  tiles.forEach(([label, value, color], i) => {
    const x = left + i * (tileW + gap);
    doc.roundedRect(x, tileY, tileW, 64, 6).fill(C.soft);
    doc.rect(x, tileY, tileW, 3).fill(color);
    font(false).fontSize(7).fillColor(C.muted).text(safe(label.toUpperCase()), x + 8, tileY + 10, { width: tileW - 16, lineGap: 0.5 });
    font(true).fontSize(20).fillColor(color).text(String(value), x + 8, tileY + 34, { width: tileW - 16, lineBreak: false });
  });
  doc.y = tileY + 72;
  font(false).fontSize(8).fillColor(C.muted).text(
    safe(`Total test cases: ${summary.total}. Pass rate: passed test cases out of all test cases in the run. Of the ${summary.executed} executed test cases (passed and failed), ${summary.passRateExecuted}% passed.`),
    left,
    doc.y,
    { width }
  );

  // ----- status distribution bar -----
  const barY = doc.y + 8;
  let x = left;
  const parts = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].map((s) => [s, summary[s.toLowerCase()]]).filter(([, n]) => n > 0);
  parts.forEach(([status, n], i) => {
    const w = summary.total ? (n / summary.total) * width : 0;
    doc.rect(x, barY, Math.max(0, w - (i < parts.length - 1 ? 2 : 0)), 10).fill(C[status]);
    x += w;
  });
  let lx = left;
  const legendY = barY + 16;
  ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'].forEach((s) => {
    const label = `${s.charAt(0)}${s.slice(1).toLowerCase()} ${summary[s.toLowerCase()]}`;
    doc.rect(lx, legendY + 1, 8, 8).fill(C[s]);
    font(false).fontSize(8.5).fillColor(C.text).text(label, lx + 12, legendY, { lineBreak: false });
    lx += 12 + doc.widthOfString(label) + 18;
  });
  doc.y = legendY + 14;

  // ----- overall summary -----
  heading('Overall execution summary');
  font(false).fontSize(9.5).fillColor(C.text).text(safe(data.conclusion), left, doc.y, { width, lineGap: 2 });

  // ----- overview table -----
  heading(`Results overview (${summary.total} test cases)`);
  const cols = [
    ['ID', 42],
    ['Test case', 222],
    ['Module', 125],
    ['Status', 66],
    ['Duration', width - 42 - 222 - 125 - 66],
  ];
  const tableHeader = () => {
    const y = doc.y;
    doc.rect(left, y, width, 18).fill(C.navy);
    let cx = left;
    cols.forEach(([h, w]) => {
      font(true).fontSize(8).fillColor('#FFFFFF').text(h, cx + 5, y + 5, { width: w - 10, lineBreak: false });
      cx += w;
    });
    doc.y = y + 18;
  };
  ensure(40);
  tableHeader();
  data.results.forEach((r, i) => {
    font(false).fontSize(8.5);
    const titleH = doc.heightOfString(safe(r.title), { width: cols[1][1] - 10 });
    const moduleH = doc.heightOfString(safe(r.module || '-'), { width: cols[2][1] - 10 });
    const h = Math.max(titleH, moduleH, 15) + 8;
    if (doc.y + h > bottom()) {
      doc.addPage();
      tableHeader();
    }
    const y = doc.y;
    if (i % 2) doc.rect(left, y, width, h).fill(C.soft);
    let cx = left;
    font(true).fontSize(8.5).fillColor(C.ink).text(`TC-${r.testCaseId}`, cx + 5, y + 5, { width: cols[0][1] - 10, lineBreak: false });
    cx += cols[0][1];
    font(false).fontSize(8.5).fillColor(C.ink).text(safe(r.title), cx + 5, y + 5, { width: cols[1][1] - 10 });
    cx += cols[1][1];
    font(false).fontSize(8.5).fillColor(C.text).text(safe(r.module || '-'), cx + 5, y + 5, { width: cols[2][1] - 10 });
    cx += cols[2][1];
    pill(r.status, r.statusLabel, cx + 4, y + 3, cols[3][1] - 8);
    cx += cols[3][1];
    font(false).fontSize(8.5).fillColor(C.text).text(formatDuration(r.durationMs) || '-', cx + 5, y + 5, { width: cols[4][1] - 10, lineBreak: false });
    doc.moveTo(left, y + h).lineTo(left + width, y + h).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.y = y + h;
  });

  // ----- detailed results -----
  doc.addPage();
  heading('Detailed results');
  font(false).fontSize(8.5).fillColor(C.muted).text(
    'Expected vs actual result for every test case. Failed test cases include the error details, the checks that ran and a screenshot taken at the moment of failure.',
    left,
    doc.y,
    { width }
  );
  doc.moveDown(0.5);

  const field = (label, value, { color = C.text, bold = false } = {}) => {
    if (value === null || value === undefined || value === '') return;
    const text = safe(value);
    font(false).fontSize(9);
    const h = doc.heightOfString(text, { width: width - 110 });
    ensure(Math.min(h, 120) + 6);
    const y = doc.y;
    font(true).fontSize(7.5).fillColor(C.muted).text(label.toUpperCase(), left + 8, y + 1.5, { width: 96 });
    font(bold).fontSize(9).fillColor(color).text(text, left + 110, y, { width: width - 110, lineGap: 1 });
    doc.y = Math.max(doc.y, y + 12) + 4;
  };

  data.results.forEach((r) => {
    ensure(110);
    const y = doc.y + 6;
    doc.rect(left, y, width, 24).fill(TINT[r.status] || C.soft);
    doc.rect(left, y, 3, 24).fill(C[r.status] || C.SKIPPED);
    font(true).fontSize(10).fillColor(C.ink).text(safe(`TC-${r.testCaseId}  ${r.title}`), left + 10, y + 7, { width: width - 90, lineBreak: false, ellipsis: true });
    pill(r.status, r.statusLabel, left + width - 72, y + 4.5, 64);
    doc.y = y + 32;

    field('Module', r.module);
    field('Review status', r.reviewStatus);
    field('Automation', r.scenarioTitle || 'None (not executed)');
    field('Executed', r.status === 'PASSED' || r.status === 'FAILED' ? `${formatDateTime(r.startedAt)} - ${formatDuration(r.durationMs)}` : 'Not executed');
    field('Expected result', r.expectedResult, { color: C.ink });
    field('Actual result', r.actualResult, { color: C.ink });
    if (r.reason) field(r.status === 'BLOCKED' ? 'Reason blocked' : r.status === 'SKIPPED' ? 'Reason skipped' : 'Reason', r.reason, { color: C[r.status] || C.text });
    if (r.errorDetails) field('Error details', r.errorDetails, { color: C.FAILED });
    if (r.checks?.length) {
      field(
        'Checks',
        r.checks.map((c) => `${c.status === 'passed' ? '[PASS]' : c.status === 'failed' ? '[FAIL]' : '[N/A] '} ${c.label}${c.actual ? ` - ${c.actual}` : ''}`).join('\n')
      );
    }
    if (r.status === 'FAILED' && r.screenshotImage) {
      try {
        const img = doc.openImage(r.screenshotImage);
        const maxW = Math.min(width - 110, 360);
        const scale = Math.min(maxW / img.width, 220 / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ensure(h + 24);
        const iy = doc.y;
        font(true).fontSize(7.5).fillColor(C.muted).text('SCREENSHOT', left + 8, iy + 1.5, { width: 96 });
        doc.image(img, left + 110, iy, { width: w, height: h });
        doc.rect(left + 110, iy, w, h).lineWidth(0.5).strokeColor(C.line).stroke();
        doc.y = iy + h + 4;
        font(false).fontSize(7.5).fillColor(C.muted).text(safe(r.screenshotPath), left + 110, doc.y, { width: width - 110 });
        doc.y += 2;
      } catch {
        field('Screenshot', `${r.screenshotPath} (could not be embedded)`);
      }
    } else if (r.screenshotPath) {
      field('Screenshot', r.screenshotPath);
    }
    doc.moveDown(0.4);
  });

  // ----- conclusion -----
  ensure(200);
  heading('Final testing conclusion');
  font(false).fontSize(9.5).fillColor(C.text).text(safe(data.conclusion), left, doc.y, { width, lineGap: 2 });
  doc.moveDown(0.6);
  font(true).fontSize(9).fillColor(C.ink).text('How to read this report', left, doc.y, { width });
  font(false).fontSize(8.5).fillColor(C.text);
  [
    'Passed: executed in Chromium and every check matched the expected result.',
    'Failed: executed in Chromium and at least one check did not match; see the actual result, error details and screenshot.',
    'Blocked: not executed (or only partly verifiable) because the target website does not provide the feature, or no reviewed automation scenario matches the test case.',
    'Skipped: not executed, for example because the test case was not approved or the run stopped.',
    'Only approved test cases are executed. Test cases are matched to reviewed automation scenarios; AI-generated text is never executed as code.',
  ].forEach((line) => doc.text(safe(`-  ${line}`), left, doc.y, { width, lineGap: 1.5 }));

  // ----- footer on every page -----
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const saved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 34;
    doc.moveTo(left, fy - 6).lineTo(left + width, fy - 6).lineWidth(0.5).strokeColor(C.line).stroke();
    font(false).fontSize(7.5).fillColor(C.muted).text(safe(`TestPilot AI  -  ${project.name}  -  RUN-${run.id}`), left, fy, { width: width - 80, lineBreak: false, ellipsis: true });
    doc.text(`Page ${i - range.start + 1} of ${range.count}`, left, fy, { width, align: 'right', lineBreak: false });
    doc.page.margins.bottom = saved;
  }
}
