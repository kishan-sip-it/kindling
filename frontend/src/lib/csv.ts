// CSV helpers for the import wizard (spec §7.11). Files are parsed in the
// browser with Papaparse (delimiter sniffed, so Excel's ";" files work), the
// columns are guessed onto lead fields, and rows go to the API in 250-row
// batches. Error rows can be downloaded as a CSV that opens safely in Excel.
import Papa from "papaparse";

export const IMPORT_FIELDS = [
  "name", "email", "phone", "company", "company_size", "value_amount", "source", "message", "tags", "owner_email",
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

export const IMPORT_FIELD_LABELS: Record<ImportField, string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  company: "Company",
  company_size: "Company size",
  value_amount: "Deal value",
  source: "Source",
  message: "Message",
  tags: "Tags",
  owner_email: "Owner email",
};

export const BATCH_SIZE = 250;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_ROWS = 5000;

const SYNONYMS: Record<string, ImportField> = {
  name: "name", "full name": "name", fullname: "name", contact: "name", "contact name": "name", "lead name": "name",
  email: "email", "e-mail": "email", "email address": "email", "e-mail address": "email", mail: "email",
  phone: "phone", mobile: "phone", "phone number": "phone", "mobile number": "phone", telephone: "phone", whatsapp: "phone",
  company: "company", organisation: "company", organization: "company", "company name": "company", business: "company",
  "company size": "company_size", size: "company_size", employees: "company_size",
  "deal value": "value_amount", amount: "value_amount", value: "value_amount", "deal amount": "value_amount", "value amount": "value_amount",
  source: "source", "lead source": "source", channel: "source",
  message: "message", notes: "message", note: "message", comments: "message", comment: "message", description: "message",
  tags: "tags", tag: "tags", labels: "tags",
  owner: "owner_email", "owner email": "owner_email", "assigned to": "owner_email", "assignee email": "owner_email",
};

function normalizeHeader(header: string): string {
  return header.replace(/^\uFEFF/, "").trim().toLowerCase().replace(/[_\s]+/g, " ");
}

/** Guesses a lead field per column (case, space, underscore and BOM insensitive).
 *  A field is used once; later columns with the same guess stay unmapped (""). */
export function guessMapping(headers: string[]): Record<string, ImportField | ""> {
  const used = new Set<ImportField>();
  const out: Record<string, ImportField | ""> = {};
  for (const header of headers) {
    const field = SYNONYMS[normalizeHeader(header)];
    if (field && !used.has(field)) {
      used.add(field);
      out[header] = field;
    } else {
      out[header] = "";
    }
  }
  return out;
}

export interface ParsedCsv {
  headers: string[];
  rows: Array<Record<string, string>>;
}

/** Parses CSV text with a header row. Strips a UTF-8 BOM, sniffs the delimiter
 *  (comma, semicolon, tab) and keeps quoted newlines inside cells. */
export function parseCsv(text: string): ParsedCsv {
  const result = Papa.parse<Record<string, string>>(text.replace(/^\uFEFF/, ""), {
    header: true,
    skipEmptyLines: "greedy",
    delimitersToGuess: [",", ";", "\t", "|"],
    transformHeader: (h) => h.trim(),
  });
  const headers = (result.meta.fields ?? []).filter((h) => h !== "");
  const rows = result.data.map((row) => {
    const clean: Record<string, string> = {};
    for (const h of headers) clean[h] = row[h] ?? "";
    return clean;
  });
  return { headers, rows };
}

export function chunk<T>(rows: T[], size = BATCH_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}

export const IMPORT_ERROR_TEXT: Record<string, string> = {
  name_required: "Name is missing",
  email_required: "Email is missing",
  email_invalid: "Email is not valid",
  value_invalid: "Deal value is not a number",
  value_out_of_range: "Deal value is too large",
  owner_not_found: "Owner email is not an active teammate",
  tag_too_long: "A tag is longer than 40 characters",
  name_too_long: "Name is too long",
  phone_too_long: "Phone is too long",
  company_too_long: "Company is too long",
  company_size_too_long: "Company size is too long",
  message_too_long: "Message is too long",
};

export function importErrorText(code: string): string {
  return IMPORT_ERROR_TEXT[code] ?? code.replace(/_/g, " ");
}

/** One CSV cell: quoted when it holds a quote, comma or newline;
 *  cells starting with = + - @ get a leading ' so Excel does not run them. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export interface ErrorRow {
  /** Line in the uploaded file (header is line 1). */
  line: number;
  cells: Record<string, string | null | undefined>;
  errors: string[];
}

/** The rows that failed, with their line, reasons and original cells. */
export function errorsToCsv(results: ErrorRow[]): string {
  const columns: string[] = [];
  for (const r of results) for (const key of Object.keys(r.cells)) if (!columns.includes(key)) columns.push(key);
  const lines = [["Line", "Errors", ...columns].map(csvCell).join(",")];
  for (const r of results) {
    lines.push([r.line, r.errors.map(importErrorText).join("; "), ...columns.map((c) => r.cells[c])].map(csvCell).join(","));
  }
  return lines.join("\r\n");
}

export const TEMPLATE_CSV =
  "Name,Email,Phone,Company,Company size,Deal value,Source,Message,Tags,Owner email\r\n" +
  "Priya Sharma,priya@example.com,+91 98765 43210,Acme Solar,11-50,240000,referral,Wants a quote for 40 panels,solar;pune,\r\n";
