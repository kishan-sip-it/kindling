// Horizontal single-series bars (spec §7.9): hand-made SVG in ember, unless a
// row carries its own stage colour. Every bar links to its filtered list.
import { Link } from "react-router-dom";

export interface BarItem {
  key: string;
  label: string;
  value: number;
  display: string;
  detail?: string;
  href: string;
  color?: string;
  highlight?: boolean;
}

export function Bar({ value, max, color = "var(--ember)" }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.max((value / max) * 100, value > 0 ? 1.5 : 0) : 0;
  return (
    <svg aria-hidden className="block h-2.5 w-full" preserveAspectRatio="none" viewBox="0 0 100 10">
      <rect x="0" y="0" width="100" height="10" rx="2" fill="var(--sunken)" />
      <rect x="0" y="0" width={pct} height="10" rx="2" fill={color} />
    </svg>
  );
}

export function BarList({ items, label }: { items: BarItem[]; label: string }) {
  const max = Math.max(0, ...items.map((i) => i.value));
  const summary = `${label}: ${items.map((i) => `${i.label} ${i.display}`).join(", ")}`;
  return (
    <ul aria-label={summary} className="flex flex-col gap-1">
      {items.map((item) => (
        <li key={item.key}>
          <Link
            to={item.href}
            aria-label={`${item.label}: ${item.display}${item.detail ? `, ${item.detail}` : ""}`}
            className={"flex flex-col gap-1 rounded-ctl px-2 py-1.5 hover:bg-sunken" + (item.highlight ? " bg-ember-soft" : "")}
          >
            <span className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-ink">{item.label}</span>{" "}
              <span className="num shrink-0 text-ink-2">
                {item.display}
                {item.detail && <span className="text-ink-3"> · {item.detail}</span>}
              </span>
            </span>
            <Bar value={item.value} max={max} color={item.color} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
