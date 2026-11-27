// csv.js — pure CSV building. No DOM and no app imports, so Node can test it.
//
// CRITICAL rules (see references/patterns/exports.md):
// 1. Every text cell is viewer text. A cell that starts with = + - @ tab or CR would run as a formula
//    when someone opens the file in a spreadsheet, so it gets a leading apostrophe.
// 2. RFC 4180 quoting: wrap a cell that holds a quote, comma, CR or LF, and double the quotes inside it.
// 3. Rows end with \r\n, including the last one.

export function neutralise(v) {
  const s = String(v === null || v === undefined ? "" : v);
  return /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
}

export function csvCell(v) {
  if (typeof v === "number" && isFinite(v)) return String(v);      // numbers the page computed stay numbers
  const s = neutralise(v);
  return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

export function csvRow(cells) { return cells.map(csvCell).join(","); }

// head: string[]; rows: (string|number)[][]
export function buildCsv(head, rows) {
  return [csvRow(head)].concat(rows.map(csvRow)).join("\r\n") + "\r\n";
}

export function safeFilename(title, suffix) {
  const base = String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "export";
  return base + (suffix || ".csv");
}
