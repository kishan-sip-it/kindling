// The "Show table" view of a report block: a plain, labelled table with
// tabular numbers. A column with `href` links each cell to its Leads list.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "../../ui/cn";

export interface Column<T> {
  key: string;
  label: string;
  numeric?: boolean;
  render: (row: T) => ReactNode;
  href?: (row: T) => string | null;
}

export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  highlight,
}: {
  label: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  highlight?: (row: T) => boolean;
}) {
  return (
    <div className="-mx-1 overflow-x-auto">
      <table aria-label={label} className="num w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-line text-ink-3">
            {columns.map((c) => (
              <th key={c.key} scope="col" className={cn("px-1 py-2 font-semibold", c.numeric ? "text-right" : "text-left")}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={cn("border-b border-line last:border-0", highlight?.(row) && "bg-ember-soft")}>
              {columns.map((c, i) => {
                const content = c.render(row);
                const href = c.href?.(row);
                const Cell = i === 0 ? "th" : "td";
                return (
                  <Cell key={c.key} scope={i === 0 ? "row" : undefined} className={cn("px-1 py-2 font-normal", c.numeric ? "text-right" : "text-left")}>
                    {href ? (
                      <Link to={href} className="text-ink underline decoration-line underline-offset-2 hover:decoration-ember">
                        {content}
                      </Link>
                    ) : (
                      content
                    )}
                  </Cell>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
