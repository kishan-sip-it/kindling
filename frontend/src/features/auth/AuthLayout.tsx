// Sign-in and the forced password change share one layout (spec §7.3):
// phones get one column; from 768 a form panel anchored to the left edge
// (480 px from 1024) and a dark ember panel filling the rest of the width.
import { CalendarCheck, Columns3, LineChart } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { FlameMark } from "../../ui/FlameMark";
import { MiniBoard } from "../public/MiniBoard";

export function Wordmark() {
  return (
    <Link to="/" className="flex w-fit items-center gap-2 rounded-ctl" aria-label="Kindling home">
      <FlameMark />
      <span className="font-display text-lg text-ink">Kindling</span>
    </Link>
  );
}

const INSIDE = [
  { icon: CalendarCheck, text: "Today lists who to call, what's overdue and who's waiting." },
  { icon: Columns3, text: "The board shows every deal from Spark to Ablaze." },
  { icon: LineChart, text: "Reports where every number opens the leads behind it." },
];

function InsidePanel() {
  return (
    // data-theme="dark" swaps the tokens for this panel only.
    <aside data-theme="dark" aria-label="What's inside" className="hidden min-w-0 flex-col gap-8 overflow-hidden bg-bg py-10 pl-8 text-ink md:flex 2xl:py-12 2xl:pl-12">
      <div className="flex flex-col gap-4 pr-8">
        <h2 className="font-display text-xl text-ink">What's inside</h2>
        <ul className="flex flex-col gap-3">
          {INSIDE.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-start gap-3 text-md text-ink-2">
              <Icon aria-hidden strokeWidth={1.75} className="mt-0.5 size-5 shrink-0 text-ember" />
              <span className="max-w-[70ch]">{text}</span>
            </li>
          ))}
        </ul>
      </div>
      {/* Cropped at the right edge on purpose: the board runs off the screen. */}
      <MiniBoard variant="compact" className="2xl:hidden" />
      <MiniBoard variant="hero" className="hidden 2xl:block" />
    </aside>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-bg md:grid-cols-[400px_minmax(0,1fr)] lg:grid-cols-[480px_minmax(0,1fr)]">
      <main id="main" className="flex min-w-0 flex-col gap-10 border-line bg-surface px-4 py-6 md:border-r md:px-8 md:py-10">
        <Wordmark />
        <div className="flex flex-col gap-6 md:mt-[8vh]">{children}</div>
      </main>
      <InsidePanel />
    </div>
  );
}
