import type { ImportField } from "../../lib/csv";

export type Mapping = Record<string, ImportField | "">;
export type Policy = "skip" | "update";
export type RowStatus = "created" | "updated" | "duplicate" | "error";

export interface CsvFile {
  name: string;
  headers: string[];
  rows: Array<Record<string, string>>;
}

/** One row's dry-run outcome; `index` is the row's position in the file. */
export interface RowResult {
  index: number;
  status: RowStatus;
  errors: string[];
}

export interface ImportResponse {
  results: Array<{ row: number; status: RowStatus; errors: string[]; lead_id: string | null }>;
  tag: { id: string; name: string } | null;
}

export interface Counts {
  created: number;
  duplicate: number;
  error: number;
}

export function countResults(results: RowResult[]): Counts {
  const counts: Counts = { created: 0, duplicate: 0, error: 0 };
  for (const r of results) {
    if (r.status === "created") counts.created += 1;
    else if (r.status === "error") counts.error += 1;
    else counts.duplicate += 1;
  }
  return counts;
}
