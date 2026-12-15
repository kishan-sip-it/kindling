import { Link } from "react-router-dom";
import { buttonClass } from "../../ui/Button";
import { FlameMark } from "../../ui/FlameMark";

/** 404 (spec §7.12). Inside the shell it fills the content area; outside it, the page. */
export function NotFound({ standalone = false }: { standalone?: boolean }) {
  const body = (
    <section aria-labelledby="nf-title" className="flex flex-col items-start gap-4">
      <p className="num text-sm font-semibold text-ember">404</p>
      <h1 id="nf-title" className="font-display text-xl text-ink md:text-2xl">
        This page doesn't exist.
      </h1>
      <p className="max-w-[70ch] text-base text-ink-2">The link may be old, or the page has moved.</p>
      <div className="flex flex-wrap gap-2">
        <Link to="/today" className={buttonClass("primary")}>
          Today
        </Link>
        <Link to="/leads" className={buttonClass("secondary")}>
          Leads
        </Link>
      </div>
    </section>
  );
  if (!standalone) return body;
  return (
    <main id="main" className="flex min-h-dvh flex-col gap-10 bg-bg px-4 py-6 md:px-6 2xl:px-8">
      <Link to="/" className="flex items-center gap-2" aria-label="Kindling home">
        <FlameMark />
        <span className="font-display text-lg text-ink">Kindling</span>
      </Link>
      {body}
    </main>
  );
}
