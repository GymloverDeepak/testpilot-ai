import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Table2 } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import SegmentedControl from '../ui/SegmentedControl.jsx';
import { buildTrendSeries, summarizeRuns, runsInLastDays } from '../../utils/analytics.js';
import { formatNumber, formatShortDate } from '../../utils/format.js';
import { RESULT_SERIES, RESULT_HEX } from '../../utils/testRunMeta.js';

const COLORS = { surface: 'var(--color-navy-850)', grid: 'var(--color-navy-700)', tick: '#94a3b8' };

const RANGE_OPTIONS = [
  { value: 7, label: '7D' },
  { value: 30, label: '30D' },
  { value: 90, label: '90D' },
];

const VIEW_OPTIONS = [
  { value: 'chart', label: 'Chart view', icon: BarChart3 },
  { value: 'table', label: 'Table view', icon: Table2 },
];

const bucketLabel = (point) => (point.bucketDays > 1 ? `Week of ${formatShortDate(point.start)}` : formatShortDate(point.start));

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-navy-600 bg-navy-900/95 px-3.5 py-3 text-xs shadow-2xl backdrop-blur">
      <p className="mb-2 font-medium text-slate-300">{bucketLabel(point)}</p>
      {point.runs === 0 ? (
        <p className="text-slate-400">No test runs</p>
      ) : (
        <ul className="space-y-1.5">
          {RESULT_SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-sm" style={{ background: RESULT_HEX[s.key] }} aria-hidden="true" />
              <span className="font-semibold text-white tabular-nums">{formatNumber(point[s.key])}</span>
              <span className="text-slate-400">{s.label.toLowerCase()}</span>
            </li>
          ))}
          <li className="border-t border-navy-700 pt-1.5 text-slate-400">
            {point.runs} {point.runs === 1 ? 'run' : 'runs'}
          </li>
        </ul>
      )}
    </div>
  );
}

/** Results of real test runs per day (stacked by status), with a table alternative. */
export default function TestTrendsChart({ runs }) {
  const [range, setRange] = useState(30);
  const [view, setView] = useState('chart');

  const series = useMemo(() => buildTrendSeries(runs, range), [runs, range]);
  const summary = useMemo(() => summarizeRuns(runsInLastDays(runs, range)), [runs, range]);
  const hasData = summary.runs > 0;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title="Execution History"
        description={
          hasData
            ? `${formatNumber(summary.runs)} ${summary.runs === 1 ? 'run' : 'runs'} · ${formatNumber(summary.total)} results in the last ${range} days`
            : `No test runs in the last ${range} days`
        }
        actions={
          <>
            <SegmentedControl label="Time range" value={range} onChange={setRange} options={RANGE_OPTIONS} />
            <SegmentedControl label="Display" value={view} onChange={setView} options={VIEW_OPTIONS} iconOnly />
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-5 pt-4 text-xs text-slate-400">
        {RESULT_SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: RESULT_HEX[s.key] }} aria-hidden="true" />
            {s.label}
          </span>
        ))}
      </div>

      {view === 'chart' ? (
        <div className="h-72 px-2 pt-3 pb-4 sm:px-4 xl:h-auto xl:min-h-72 xl:flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={COLORS.grid} strokeOpacity={0.6} />
              <XAxis dataKey="start" tickFormatter={(ts) => formatShortDate(ts)} tick={{ fill: COLORS.tick, fontSize: 11 }} axisLine={{ stroke: COLORS.grid }} tickLine={false} minTickGap={16} />
              <YAxis allowDecimals={false} tick={{ fill: COLORS.tick, fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
              <Tooltip content={<TrendTooltip />} cursor={{ fill: 'rgb(38 53 90 / 0.35)' }} />
              {RESULT_SERIES.map((s) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} stackId="results" fill={RESULT_HEX[s.key]} stroke={COLORS.surface} strokeWidth={1} maxBarSize={36} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="relative mt-3 max-h-72 overflow-y-auto px-5 pb-4">
          <table className="w-full text-sm">
            <caption className="sr-only">Test results per period</caption>
            <thead className="sticky top-0 bg-navy-850 text-xs text-slate-400 uppercase">
              <tr>
                <th scope="col" className="py-2 text-left font-medium">Period</th>
                <th scope="col" className="py-2 text-right font-medium">Runs</th>
                {RESULT_SERIES.map((s) => (
                  <th key={s.key} scope="col" className="py-2 text-right font-medium">{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-700/60 text-slate-300 tabular-nums">
              {[...series].reverse().filter((p) => p.runs > 0).map((point) => (
                <tr key={point.start}>
                  <td className="py-2">{bucketLabel(point)}</td>
                  <td className="py-2 text-right">{point.runs}</td>
                  {RESULT_SERIES.map((s) => (
                    <td key={s.key} className="py-2 text-right">{formatNumber(point[s.key])}</td>
                  ))}
                </tr>
              ))}
              {!hasData && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">No test runs in this period.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
