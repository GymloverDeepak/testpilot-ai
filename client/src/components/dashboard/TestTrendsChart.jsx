import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Rectangle, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Table2 } from 'lucide-react';

import Card, { CardHeader } from '../ui/Card.jsx';
import SegmentedControl from '../ui/SegmentedControl.jsx';
import DemoBadge from '../ui/DemoBadge.jsx';
import { buildTrendSeries, summarizeRuns, runsInLastDays } from '../../utils/analytics.js';
import { formatNumber, formatPercent, formatShortDate } from '../../utils/format.js';

// Chart colors come from the theme tokens in index.css.
const COLORS = {
  passed: 'var(--color-chart-pass)',
  failed: 'var(--color-chart-fail)',
  surface: 'var(--color-navy-850)',
  grid: 'var(--color-navy-700)',
  tick: '#94a3b8', // slate-400
};

const RANGE_OPTIONS = [
  { value: 7, label: 'Last 7 Days' },
  { value: 30, label: 'Last 30 Days' },
  { value: 90, label: 'Last 90 Days' },
];

const VIEW_OPTIONS = [
  { value: 'chart', label: 'Chart view', icon: BarChart3 },
  { value: 'table', label: 'Table view', icon: Table2 },
];

const SERIES = [
  { key: 'passed', label: 'Passed' },
  { key: 'failed', label: 'Failed' },
];

const bucketLabel = (point) =>
  point.bucketDays > 1 ? `Week of ${formatShortDate(point.start)}` : formatShortDate(point.start);

// Stacked segments: "failed" sits on top, so it gets the rounded top; "passed"
// is rounded only when there is nothing above it.
const segmentShape = (key) =>
  function Segment(props) {
    const isTop = key === 'failed' || props.payload.failed === 0;
    return <Rectangle {...props} radius={isTop ? [4, 4, 0, 0] : 0} />;
  };
const PassedShape = segmentShape('passed');
const FailedShape = segmentShape('failed');

function TrendTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const total = point.passed + point.failed;

  return (
    <div className="rounded-xl border border-navy-600 bg-navy-900/95 px-3.5 py-3 text-xs shadow-2xl backdrop-blur">
      <p className="mb-2 font-medium text-slate-300">{bucketLabel(point)}</p>
      {total === 0 ? (
        <p className="text-slate-400">No test runs</p>
      ) : (
        <ul className="space-y-1.5">
          {[...SERIES].reverse().map((s) => (
            <li key={s.key} className="flex items-center gap-2">
              <span className="h-0.5 w-3 rounded-full" style={{ background: COLORS[s.key] }} aria-hidden="true" />
              <span className="font-semibold text-white tabular-nums">{formatNumber(point[s.key])}</span>
              <span className="text-slate-400">{s.label.toLowerCase()}</span>
            </li>
          ))}
          <li className="border-t border-navy-700 pt-1.5 text-slate-400">
            {point.runs} {point.runs === 1 ? 'run' : 'runs'} · {formatPercent(point.passed / total)} pass rate
          </li>
        </ul>
      )}
    </div>
  );
}

/** Stacked bars of passed vs failed tests over the selected range, with a table alternative. */
export default function TestTrendsChart({ runs }) {
  const [range, setRange] = useState(30);
  const [view, setView] = useState('chart');

  const series = useMemo(() => buildTrendSeries(runs, range), [runs, range]);
  const summary = useMemo(() => summarizeRuns(runsInLastDays(runs, range)), [runs, range]);
  const hasData = summary.runs > 0;

  return (
    <Card className="flex h-full flex-col">
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            Test Execution Trends <DemoBadge />
          </span>
        }
        description={
          hasData
            ? `${formatNumber(summary.runs)} runs · ${formatNumber(summary.total)} tests · ${formatPercent(summary.passed / summary.total)} pass rate`
            : 'No test runs in this period'
        }
        actions={
          <>
            <SegmentedControl
              label="Time range"
              value={range}
              onChange={setRange}
              options={RANGE_OPTIONS.map((o) => ({ ...o, label: o.label.replace('Last ', '').replace(' Days', 'D') }))}
            />
            <SegmentedControl label="Display" value={view} onChange={setView} options={VIEW_OPTIONS} iconOnly />
          </>
        }
      />

      {/* Legend (always shown: two series, and red/green alone is not color-blind safe). */}
      <div className="flex items-center gap-5 px-5 pt-4 text-xs text-slate-400">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORS[s.key] }} aria-hidden="true" />
            {s.label} tests
          </span>
        ))}
        <span className="ml-auto hidden sm:inline">{RANGE_OPTIONS.find((o) => o.value === range).label}</span>
      </div>

      {view === 'chart' ? (
        <div className="h-72 px-2 pt-3 pb-4 sm:px-4 xl:h-auto xl:min-h-72 xl:flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke={COLORS.grid} strokeOpacity={0.6} />
              <XAxis
                dataKey="start"
                tickFormatter={(ts) => formatShortDate(ts)}
                tick={{ fill: COLORS.tick, fontSize: 11 }}
                axisLine={{ stroke: COLORS.grid }}
                tickLine={false}
                minTickGap={16}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: COLORS.tick, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={44}
              />
              <Tooltip content={<TrendTooltip />} cursor={{ fill: 'rgb(38 53 90 / 0.35)' }} />
              <Bar
                dataKey="passed"
                name="Passed"
                stackId="tests"
                fill={COLORS.passed}
                stroke={COLORS.surface}
                strokeWidth={1}
                maxBarSize={36}
                shape={PassedShape}
                isAnimationActive={false}
              />
              <Bar
                dataKey="failed"
                name="Failed"
                stackId="tests"
                fill={COLORS.failed}
                stroke={COLORS.surface}
                strokeWidth={1}
                maxBarSize={36}
                shape={FailedShape}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="relative mt-3 max-h-72 overflow-y-auto px-5 pb-4">
          <table className="w-full text-sm">
            <caption className="sr-only">Passed and failed tests per period</caption>
            <thead className="sticky top-0 bg-navy-850 text-xs text-slate-400 uppercase">
              <tr>
                <th scope="col" className="py-2 text-left font-medium">Period</th>
                <th scope="col" className="py-2 text-right font-medium">Runs</th>
                <th scope="col" className="py-2 text-right font-medium">Passed</th>
                <th scope="col" className="py-2 text-right font-medium">Failed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-navy-700/60 text-slate-300 tabular-nums">
              {[...series].reverse().map((point) => (
                <tr key={point.start}>
                  <td className="py-2">{bucketLabel(point)}</td>
                  <td className="py-2 text-right">{point.runs}</td>
                  <td className="py-2 text-right">{formatNumber(point.passed)}</td>
                  <td className="py-2 text-right">{formatNumber(point.failed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
