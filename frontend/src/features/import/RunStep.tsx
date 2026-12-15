// Step 4 (spec §7.11): real import, batch by batch, with progress and the
// summary "{n} leads imported" + "View them" (the import tag's list).
import { Link } from "react-router-dom";
import { Button, buttonClass } from "../../ui/Button";

export interface RunState {
  done: number;
  total: number;
  imported: number;
  skipped: number;
  failed: number;
  tagId: string | null;
  error: string | null;
  finished: boolean;
}

export function RunStep({ state, onAgain }: { state: RunState; onAgain: () => void }) {
  const pct = state.total ? Math.round((state.done / state.total) * 100) : 0;
  const noun = state.imported === 1 ? "lead" : "leads";
  return (
    <section aria-labelledby="run-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6">
      <h2 id="run-title" className="text-md font-semibold text-ink">
        {state.finished ? `${state.imported} ${noun} imported` : "Importing…"}
      </h2>
      <div
        role="progressbar"
        aria-label="Import progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-2 w-full overflow-hidden rounded-full bg-sunken"
      >
        <div className="h-full bg-ember transition-[width]" style={{ width: `${pct}%` }} />
      </div>
      <p className="num text-sm text-ink-2" aria-live="polite">
        {state.finished
          ? [state.skipped ? `${state.skipped} duplicates skipped` : null, state.failed ? `${state.failed} rows with errors` : null]
              .filter(Boolean)
              .join(" · ") || `Batch ${state.done} of ${state.total} done.`
          : `Batch ${Math.min(state.done + 1, state.total)} of ${state.total}…`}
      </p>
      {state.error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      )}
      {state.finished && (
        <div className="flex flex-wrap gap-2">
          {state.tagId && state.imported > 0 && (
            <Link to={`/leads?tag=${state.tagId}`} className={buttonClass("primary")}>
              View them
            </Link>
          )}
          <Button onClick={onAgain}>Import another file</Button>
        </div>
      )}
    </section>
  );
}
