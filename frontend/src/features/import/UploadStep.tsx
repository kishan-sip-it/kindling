// Step 1 (spec §7.11): drop zone or file picker, ≤2 MB and ≤5,000 rows, plus
// "Download template". The file is parsed here, in the browser.
import { FileUp } from "lucide-react";
import { useId, useState, type DragEvent } from "react";
import { MAX_FILE_BYTES, MAX_ROWS, TEMPLATE_CSV, parseCsv } from "../../lib/csv";
import { buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import type { CsvFile } from "./importTypes";

export const TOO_BIG = "This file is over 2 MB. Split it and import the parts.";
export const TOO_MANY_ROWS = "This file has more than 5,000 rows. Split it and import the parts.";

const TEMPLATE_HREF = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE_CSV)}`;

function readText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export function UploadStep({ onLoaded }: { onLoaded: (file: CsvFile) => void }) {
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);

  async function take(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!/\.(csv|txt)$/i.test(file.name) && !/csv|text\/plain/.test(file.type)) return setError("Pick a .csv file.");
    if (file.size > MAX_FILE_BYTES) return setError(TOO_BIG);
    setBusy(true);
    try {
      const { headers, rows } = parseCsv(await readText(file));
      if (headers.length === 0 || rows.length === 0) return setError("This file has no rows under the header row.");
      if (rows.length > MAX_ROWS) return setError(TOO_MANY_ROWS);
      onLoaded({ name: file.name, headers, rows });
    } catch {
      setError("This file could not be read. Save it as CSV (UTF-8) and try again.");
    } finally {
      setBusy(false);
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    void take(event.dataTransfer.files[0]);
  }

  return (
    <section aria-labelledby="upload-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="upload-title" className="text-md font-semibold text-ink">
          Upload a CSV file
        </h2>
        <a href={TEMPLATE_HREF} download="kindling-import-template.csv" className={buttonClass("secondary", "sm")}>
          Download template
        </a>
      </div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cn(
          "flex min-h-48 flex-col items-center justify-center gap-3 rounded-card border-2 border-dashed px-4 py-8 text-center",
          over ? "border-ember bg-ember-soft" : "border-line bg-bg",
        )}
      >
        <FileUp aria-hidden className="size-8 text-ink-3" strokeWidth={1.5} />
        <p className="text-base text-ink">Drop a CSV file here, or</p>
        <label htmlFor={inputId} className={cn(buttonClass("primary"), "cursor-pointer focus-within:ring-2")}>
          {busy ? "Reading…" : "Choose a file"}
          <span className="sr-only"> (CSV file)</span>
        </label>
        <input
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          aria-label="CSV file"
          className="sr-only"
          onChange={(e) => {
            void take(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="text-sm text-ink-3">Up to 2 MB and 5,000 rows. The first row must name the columns.</p>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
