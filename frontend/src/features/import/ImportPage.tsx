// Import `/leads/import` (admin, spec §7.11): Upload → Map → Preview → Import.
// Rows go to POST /api/leads/import in 250-row batches: dry runs for the
// preview, then the real run. ≥1600: Map and Preview side by side.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api, isApiError } from "../../lib/api";
import { chunk, guessMapping, BATCH_SIZE } from "../../lib/csv";
import { qk } from "../../lib/queryKeys";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { cn } from "../../ui/cn";
import { MAP_REQUIRED, MapStep } from "./MapStep";
import { PreviewStep } from "./PreviewStep";
import { RunStep, type RunState } from "./RunStep";
import { UploadStep } from "./UploadStep";
import { countResults, type Counts, type CsvFile, type ImportResponse, type Mapping, type Policy, type RowResult } from "./importTypes";

type Step = "upload" | "map" | "preview" | "run";

const STEPS: Array<{ key: Step; label: string }> = [
  { key: "upload", label: "Upload" },
  { key: "map", label: "Map" },
  { key: "preview", label: "Preview" },
  { key: "run", label: "Import" },
];

const errorText = (e: unknown) => (isApiError(e) ? e.message : "Something went wrong. Try again.");

function cleanMapping(mapping: Mapping): Record<string, string> {
  return Object.fromEntries(Object.entries(mapping).filter(([, v]) => v));
}

export function ImportPage() {
  const queryClient = useQueryClient();
  const wide = useMediaQuery("(min-width: 1600px)");
  const [step, setStep] = useState<Step>("upload");
  const [file, setFile] = useState<CsvFile | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [mapError, setMapError] = useState<string | null>(null);
  const [policy, setPolicy] = useState<Policy>("skip");
  const [results, setResults] = useState<RowResult[] | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [checking, setChecking] = useState<{ done: number; total: number } | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [run, setRun] = useState<RunState | null>(null);

  function reset() {
    setStep("upload");
    setFile(null);
    setMapping({});
    setResults(null);
    setCounts(null);
    setRun(null);
    setMapError(null);
    setCheckError(null);
    setPolicy("skip");
  }

  function loaded(next: CsvFile) {
    setFile(next);
    setMapping(guessMapping(next.headers));
    setResults(null);
    setCounts(null);
    setStep("map");
  }

  function changeMapping(next: Mapping) {
    setMapping(next);
    setMapError(null);
    setResults(null);
    setCounts(null);
  }

  async function check(onDuplicate: Policy = policy) {
    if (!file) return;
    const targets = Object.values(mapping);
    if (!targets.includes("name") || !targets.includes("email")) {
      setMapError(MAP_REQUIRED);
      return;
    }
    setMapError(null);
    setCheckError(null);
    setResults(null);
    setCounts(null);
    setStep("preview");
    const batches = chunk(file.rows);
    const all: RowResult[] = [];
    setChecking({ done: 0, total: batches.length });
    try {
      for (const [b, rows] of batches.entries()) {
        const res = await api.post<ImportResponse>("/api/leads/import", { rows, mapping: cleanMapping(mapping), on_duplicate: onDuplicate, dry_run: true });
        for (const r of res.results) all.push({ index: b * BATCH_SIZE + r.row, status: r.status, errors: r.errors });
        setChecking({ done: b + 1, total: batches.length });
      }
      setResults(all);
      setCounts(countResults(all));
    } catch (e) {
      setCheckError(errorText(e));
    } finally {
      setChecking(null);
    }
  }

  function changePolicy(next: Policy) {
    setPolicy(next);
    void check(next);
  }

  async function importAll() {
    if (!file) return;
    const batches = chunk(file.rows);
    const state: RunState = { done: 0, total: batches.length, imported: 0, skipped: 0, failed: 0, tagId: null, error: null, finished: false };
    setRun({ ...state });
    setStep("run");
    try {
      for (const [b, rows] of batches.entries()) {
        const res = await api.post<ImportResponse>("/api/leads/import", { rows, mapping: cleanMapping(mapping), on_duplicate: policy, dry_run: false });
        for (const r of res.results) {
          if (r.status === "created" || r.status === "updated") state.imported += 1;
          else if (r.status === "duplicate") state.skipped += 1;
          else state.failed += 1;
        }
        state.tagId = res.tag?.id ?? state.tagId;
        state.done = b + 1;
        setRun({ ...state });
      }
    } catch (e) {
      state.error = `Batch ${state.done + 1} of ${state.total} failed: ${errorText(e)} The batches before it were imported.`;
    }
    state.finished = true;
    setRun({ ...state });
    for (const key of [qk.leads(), qk.pipeline(), qk.today(), qk.tags(), qk.report()]) void queryClient.invalidateQueries({ queryKey: key });
  }

  const current = STEPS.findIndex((s) => s.key === step);
  const showMap = file && (step === "map" || (wide && step === "preview"));
  const showPreview = file && (step === "preview" || (wide && step === "map"));

  return (
    <div className="flex min-w-0 flex-col gap-4 md:gap-6">
      <header className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h1 className="font-display text-xl text-ink">Import leads</h1>
        <ol aria-label="Steps" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {STEPS.map((s, i) => (
            <li key={s.key} aria-current={i === current ? "step" : undefined} className={cn("flex items-center gap-2", i === current ? "font-semibold text-ember" : i < current ? "text-ink" : "text-ink-3")}>
              <span aria-hidden className={cn("num flex size-6 items-center justify-center rounded-full border text-xs", i === current ? "border-ember" : "border-line")}>
                {i + 1}
              </span>
              {s.label}
            </li>
          ))}
        </ol>
      </header>

      {step === "upload" && <UploadStep onLoaded={loaded} />}

      {(showMap || showPreview) && file && (
        <div className={cn("grid min-w-0 items-start gap-4 md:gap-6", wide && "grid-cols-2")}>
          {showMap && (
            <MapStep
              file={file}
              mapping={mapping}
              onChange={changeMapping}
              onCheck={() => void check()}
              onRestart={reset}
              error={mapError}
              checking={!!checking}
            />
          )}
          {showPreview && (
            <PreviewStep
              file={file}
              results={results}
              counts={counts}
              progress={checking}
              policy={policy}
              onPolicy={changePolicy}
              onImport={() => void importAll()}
              onBack={wide ? undefined : () => setStep("map")}
              error={checkError}
            />
          )}
        </div>
      )}

      {step === "run" && run && <RunStep state={run} onAgain={reset} />}
    </div>
  );
}
