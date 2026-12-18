import { FileDown, FileSpreadsheet, FileText } from 'lucide-react';

import Button from '../ui/Button.jsx';
import { reportUrl } from '../../services/testRun.service.js';

const FORMATS = [
  { format: 'pdf', label: 'Download PDF', icon: FileText },
  { format: 'xlsx', label: 'Download Excel', icon: FileSpreadsheet },
  { format: 'csv', label: 'Download CSV', icon: FileDown },
];

/** Download links for a run's report. The backend sends each file as an attachment. */
export default function ReportDownloads({ runId, disabled = false, size = 'sm', className = '' }) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="group" aria-label={`Download the report of run ${runId}`}>
      {FORMATS.map(({ format, label, icon }, i) =>
        disabled ? (
          <Button key={format} variant={i === 0 ? 'primary' : 'secondary'} size={size} icon={icon} disabled title="Available when the run has finished">
            {label}
          </Button>
        ) : (
          <Button key={format} as="a" href={reportUrl(runId, format)} download variant={i === 0 ? 'primary' : 'secondary'} size={size} icon={icon}>
            {label}
          </Button>
        )
      )}
    </div>
  );
}
