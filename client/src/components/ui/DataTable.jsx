import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Responsive, paginated table.
 * - md and up: a regular table (scrolls horizontally if needed).
 * - mobile: each row becomes a card with label/value pairs.
 *
 * columns: [{ key, header, render?(row), className?, align?: 'right', primary?: true, hideOnMobile?: true }]
 * Pass a memoized `data` array: the table returns to page 1 when it changes.
 * Pass `resetKey` instead to return to page 1 only when that value changes
 * (e.g. the filters), so updating a row in place keeps the current page.
 */
export default function DataTable({ columns, data, rowKey = 'id', pageSize = 10, emptyState, caption, resetKey }) {
  const [page, setPage] = useState(1);
  const resetOn = resetKey === undefined ? data : resetKey;
  const [prevResetOn, setPrevResetOn] = useState(resetOn);

  // Reset to the first page when the data (or resetKey) changes.
  if (resetOn !== prevResetOn) {
    setPrevResetOn(resetOn);
    setPage(1);
  }

  if (data.length === 0) return emptyState || null;

  const pageCount = Math.max(1, Math.ceil(data.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const firstIndex = (currentPage - 1) * pageSize;
  const rows = data.slice(firstIndex, firstIndex + pageSize);

  const cell = (column, row) => (column.render ? column.render(row) : row[column.key]);
  const primaryColumn = columns.find((c) => c.primary) || columns[0];
  const mobileColumns = columns.filter((c) => c !== primaryColumn && !c.hideOnMobile);

  return (
    <div>
      {/* Desktop / tablet table */}
      <div className="relative hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-navy-700 text-xs tracking-wide text-slate-400 uppercase">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`px-5 py-3 font-medium whitespace-nowrap ${column.align === 'right' ? 'text-right' : ''}`}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-700/60">
            {rows.map((row) => (
              <tr key={row[rowKey]} className="transition-colors hover:bg-navy-800/50">
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-5 py-3.5 align-middle text-slate-300 ${column.align === 'right' ? 'text-right' : ''} ${column.className || ''}`}
                  >
                    {cell(column, row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile cards */}
      <ul className="divide-y divide-navy-700/60 md:hidden">
        {rows.map((row) => (
          <li key={row[rowKey]} className="px-4 py-4">
            <div className="text-sm text-slate-100">{cell(primaryColumn, row)}</div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3">
              {mobileColumns.map((column) => (
                <div key={column.key} className="min-w-0">
                  {column.header && <dt className="text-[11px] tracking-wide text-slate-500 uppercase">{column.header}</dt>}
                  <dd className="mt-0.5 text-sm break-words text-slate-300">{cell(column, row)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      {/* Pagination */}
      {pageCount > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-navy-700 px-5 py-3 text-sm text-slate-400">
          <span>
            {firstIndex + 1}–{firstIndex + rows.length} of {data.length}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(currentPage - 1)}
              disabled={currentPage === 1}
              aria-label="Previous page"
              className="rounded-lg p-1.5 hover:bg-navy-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <span className="px-2 tabular-nums">
              {currentPage} / {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage(currentPage + 1)}
              disabled={currentPage === pageCount}
              aria-label="Next page"
              className="rounded-lg p-1.5 hover:bg-navy-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
