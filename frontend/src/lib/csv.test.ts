import { describe, expect, it } from "vitest";
import { chunk, errorsToCsv, guessMapping, parseCsv } from "./csv";

describe("csv", () => {
  it("guessMapping strips BOM and knows synonyms (Review Focus 4)", () => {
    expect(guessMapping(["\uFEFFName", "E-mail", "Mobile", "Organisation", "Notes"])).toEqual({
      "\uFEFFName": "name",
      "E-mail": "email",
      Mobile: "phone",
      Organisation: "company",
      Notes: "message",
    });
    expect(guessMapping(["Full Name", "Email Address", "Phone Number", "Company Name", "Deal value", "Random"])).toEqual({
      "Full Name": "name",
      "Email Address": "email",
      "Phone Number": "phone",
      "Company Name": "company",
      "Deal value": "value_amount",
      Random: "",
    });
  });

  it("never maps two columns to the same field", () => {
    expect(guessMapping(["Name", "Contact"])).toEqual({ Name: "name", Contact: "" });
  });

  it("parses a semicolon file with a quoted newline into 2 rows", () => {
    const text = '\uFEFFName;Email;Message\nPriya;priya@example.com;"Line one\nLine two"\nTom;;Hi\n';
    const parsed = parseCsv(text);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]!.Message).toBe("Line one\nLine two");
    expect(parsed.headers[0]).toBe("Name");
    expect(parsed.rows[1]!.Email).toBe("");
  });

  it("chunks 600 rows into 250, 250, 100", () => {
    const rows = Array.from({ length: 600 }, (_, i) => i);
    expect(chunk(rows).map((c) => c.length)).toEqual([250, 250, 100]);
    expect(chunk([])).toEqual([]);
  });

  it("errorsToCsv escapes quotes, commas, newlines and formulas", () => {
    const out = errorsToCsv([
      { line: 3, cells: { Name: 'Tom "TJ", Reeves', Email: "" }, errors: ["email_required"] },
      { line: 7, cells: { Name: "=HYPERLINK()", Email: "x\ny" }, errors: ["email_invalid", "name_required"] },
    ]);
    expect(out.split("\r\n")).toEqual([
      "Line,Errors,Name,Email",
      '3,Email is missing,"Tom ""TJ"", Reeves",',
      `7,Email is not valid; Name is missing,'=HYPERLINK(),"x\ny"`,
    ]);
  });
});
