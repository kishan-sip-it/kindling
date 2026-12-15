// Step 2 (spec §7.11): each column with its guessed target and a sample value.
// Name and Email must be mapped; a field can come from one column only.
import { IMPORT_FIELDS, IMPORT_FIELD_LABELS, type ImportField } from "../../lib/csv";
import { Button } from "../../ui/Button";
import { Select } from "../../ui/Select";
import type { CsvFile, Mapping } from "./importTypes";

export const MAP_REQUIRED = "Map a column to Name and one to Email.";

function sample(file: CsvFile, header: string): string {
  for (const row of file.rows.slice(0, 20)) {
    const value = (row[header] ?? "").trim();
    if (value) return value.length > 60 ? `${value.slice(0, 57)}…` : value;
  }
  return "";
}

export function MapStep({
  file,
  mapping,
  onChange,
  onCheck,
  onRestart,
  error,
  checking,
}: {
  file: CsvFile;
  mapping: Mapping;
  onChange: (mapping: Mapping) => void;
  onCheck: () => void;
  onRestart: () => void;
  error: string | null;
  checking: boolean;
}) {
  const used = new Set(Object.values(mapping).filter(Boolean));
  return (
    <section aria-labelledby="map-title" className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="map-title" className="text-md font-semibold text-ink">
            Match columns to lead fields
          </h2>
          <p className="text-sm text-ink-2">
            {file.name} · {file.rows.length.toLocaleString("en-IN")} rows
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onRestart}>
          Choose another file
        </Button>
      </div>
      <div className="-mx-1 overflow-x-auto">
        <table aria-label="Column mapping" className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-left text-ink-3">
              <th scope="col" className="px-1 py-2 font-semibold">Column and sample</th>
              <th scope="col" className="px-1 py-2 font-semibold">Lead field</th>
            </tr>
          </thead>
          <tbody>
            {file.headers.map((header) => (
              <tr key={header} className="border-b border-line last:border-0">
                <th scope="row" className="px-1 py-2 text-left font-semibold text-ink">
                  {header}
                  <span className="block max-w-[48ch] truncate font-normal text-ink-2">{sample(file, header) || "(empty)"}</span>
                </th>
                <td className="w-48 px-1 py-2 md:w-56">
                  <Select
                    aria-label={`Field for ${header}`}
                    value={mapping[header] ?? ""}
                    onChange={(e) => onChange({ ...mapping, [header]: e.target.value as ImportField | "" })}
                  >
                    <option value="">Skip this column</option>
                    {IMPORT_FIELDS.map((f) => (
                      <option key={f} value={f} disabled={used.has(f) && mapping[header] !== f}>
                        {IMPORT_FIELD_LABELS[f]}
                      </option>
                    ))}
                  </Select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end">
        <Button variant="primary" loading={checking} onClick={onCheck}>
          Check rows
        </Button>
      </div>
    </section>
  );
}
