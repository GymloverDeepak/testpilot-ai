import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import Card, { CardHeader } from '../ui/Card.jsx';
import EmptyState from '../ui/EmptyState.jsx';
import { formatNumber } from '../../utils/format.js';
import { RESULT_HEX, RESULT_SERIES } from '../../utils/testRunMeta.js';

function ProjectTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-xl border border-navy-600 bg-navy-900/95 px-3.5 py-3 text-xs shadow-2xl backdrop-blur">
      <p className="mb-2 font-medium text-slate-200">{p.name}</p>
      <ul className="space-y-1.5">
        {RESULT_SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-sm" style={{ background: RESULT_HEX[s.key] }} aria-hidden="true" />
            <span className="font-semibold text-white tabular-nums">{formatNumber(p[s.key])}</span>
            <span className="text-slate-400">{s.label.toLowerCase()}</span>
          </li>
        ))}
        <li className="border-t border-navy-700 pt-1.5 text-slate-400">
          {p.runs} {p.runs === 1 ? 'run' : 'runs'} · {p.testCases} test cases
        </li>
      </ul>
    </div>
  );
}

/** Results of all runs per project (each stored result counted once), as stacked bars plus a table. */
export default function ProjectComparison({ projects }) {
  const data = projects.map((p) => ({ ...p, short: p.name.length > 22 ? `${p.name.slice(0, 21)}…` : p.name }));
  const hasResults = data.some((p) => p.passed + p.failed + p.blocked + p.skipped > 0);
  return (
    <Card className="flex flex-col">
      <CardHeader title="Project-wise Execution" description="Results of every run, per project" />
      {!data.length ? (
        <EmptyState title="No projects yet" description="Create a project to start testing." />
      ) : (
        <>
          <div className="flex flex-wrap gap-x-5 gap-y-1 px-5 pt-4 text-xs text-slate-400">
            {RESULT_SERIES.map((s) => (
              <span key={s.key} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: RESULT_HEX[s.key] }} aria-hidden="true" />
                {s.label}
              </span>
            ))}
          </div>
          {hasResults && (
            <div className="px-2 pt-3 sm:px-4" style={{ height: Math.max(120, data.length * 52 + 40) }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 0 }} barCategoryGap="28%">
                  <CartesianGrid horizontal={false} stroke="var(--color-navy-700)" strokeOpacity={0.6} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="short" width={150} tick={{ fill: '#cbd5e1', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<ProjectTooltip />} cursor={{ fill: 'rgb(38 53 90 / 0.35)' }} />
                  {RESULT_SERIES.map((s) => (
                    <Bar key={s.key} dataKey={s.key} name={s.label} stackId="r" fill={RESULT_HEX[s.key]} stroke="var(--color-navy-850)" strokeWidth={1} maxBarSize={22} isAnimationActive={false} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="overflow-x-auto px-5 pt-2 pb-4">
            <table className="w-full text-sm">
              <caption className="sr-only">Results per project</caption>
              <thead className="text-xs text-slate-400 uppercase">
                <tr>
                  <th scope="col" className="py-2 text-left font-medium">Project</th>
                  <th scope="col" className="py-2 text-right font-medium">Runs</th>
                  {RESULT_SERIES.map((s) => (
                    <th key={s.key} scope="col" className="py-2 text-right font-medium">{s.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-navy-700/60 text-slate-300 tabular-nums">
                {data.map((p) => (
                  <tr key={p.id}>
                    <td className="max-w-48 truncate py-2 text-slate-200">{p.name}</td>
                    <td className="py-2 text-right">{p.runs}</td>
                    {RESULT_SERIES.map((s) => (
                      <td key={s.key} className="py-2 text-right">{formatNumber(p[s.key])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Card>
  );
}
