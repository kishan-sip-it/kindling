// Step 3 (spec §7.11): dry run in 250-row batches. New / Duplicate / Error
// counts, "Download errors as CSV" and the duplicate policy Skip / Update.
import { errorsToCsv, importErrorText } from "../../lib/csv";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import type { CsvFile, Counts, Policy, RowResult } from "./importTypes";

export function downloadText(text: string, filename: string) {
  if (typeof URL.createObjectURL !== "function") return;
  // BOM so Excel opens the UTF-8 file with the right characters.
  const url = URL.createObjectURL(new Blob(["﻿", text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PreviewStep({
  file,
  results,
  counts,
  progress,
  policy,
  onPolicy,
  onImport,
  onBack,
  error,
}: {
  file: CsvFile;
  results: RowResult[] | null;
  counts: Counts | null;
  progress: { done: number; total: number } | null;
  policy: Policy;
  onPolicy: (policy: Policy) => void;
  onImport: () => void;
  onBack?: () => void;
  error: string | null;
}) {
  const errorRows = (results ?? []).filter((r) => r.status === "error");
  const importable = (results ?? []).filter((r) => r.status === "created" || r.status === "updated").length;

  function downloadErrors() {
    const csv = errorsToCsv(errorRows.map((r) => ({ line: r.index + 2, cells: file.rows[r.index] ?? {}, errors: r.errors })));
    downloadText(csv, file.name.replace(/\.[^.]+$/, "") + "-errors.csv");
  }

  return (
    <section aria-labelledby="preview-title" className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="preview-title" className="text-md font-semibold text-ink">
          Preview
        </h2>
        {onBack && (
          <Button size="sm" variant="ghost" onClick={onBack}>
            Back to columns
          </Button>
        )}
      </div>
      {!counts && !progress && !error && <p className="text-sm text-ink-2">Check the rows to see what will be imported. Nothing is saved yet.</p>}
      {progress && !counts && (
        <p className="text-sm text-ink-2" aria-live="polite">
          Checking batch {Math.min(progress.done + 1, progress.total)} of {progress.total}…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      {counts && (
        <>
          <p className="num text-md font-semibold text-ink" aria-live="polite">
            {`New ${counts.created} · Duplicate ${counts.duplicate} · Error ${counts.error}`}
          </p>
          {errorRows.length > 0 && (
            <div className="flex flex-col gap-2">
              <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto text-sm text-ink-2">
                {errorRows.slice(0, 5).map((r) => (
                  <li key={r.index}>
                    Line {r.index + 2}: {r.errors.map(importErrorText).join("; ")}
                  </li>
                ))}
                {errorRows.length > 5 && <li>…and {errorRows.length - 5} more.</li>}
              </ul>
              <div>
                <Button size="sm" onClick={downloadErrors}>
                  Download errors as CSV
                </Button>
              </div>
            </div>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-ink">When a lead with the same email exists</legend>
            {(
              [
                ["skip", "Skip it", "Leave the existing lead as it is."],
                ["update", "Update it", "Fill only the existing lead's empty fields."],
              ] as const
            ).map(([value, label, hint]) => (
              <div key={value} className={cn("flex min-h-[44px] items-start gap-3 rounded-ctl border px-3 py-2", policy === value ? "border-ember" : "border-line")}>
                <input
                  id={`on-duplicate-${value}`}
                  type="radio"
                  name="on-duplicate"
                  value={value}
                  checked={policy === value}
                  onChange={() => onPolicy(value)}
                  aria-describedby={`on-duplicate-${value}-hint`}
                  className="mt-1 accent-[var(--ember)]"
                />
                <span className="flex flex-col">
                  <label htmlFor={`on-duplicate-${value}`} className="cursor-pointer text-base text-ink">
                    {label}
                  </label>
                  <span id={`on-duplicate-${value}-hint`} className="text-xs text-ink-3">
                    {hint}
                  </span>
                </span>
              </div>
            ))}
          </fieldset>
          <div className="flex justify-end">
            <Button variant="primary" disabled={importable === 0} onClick={onImport}>
              {importable === 0 ? "Nothing to import" : `Import ${importable} ${importable === 1 ? "lead" : "leads"}`}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
