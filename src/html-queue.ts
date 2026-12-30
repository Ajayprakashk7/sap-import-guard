/** Read a conventional flat HTML export table without executing any markup. */
function cellText(html: string): string {
  const entities: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  };
  return html.replace(/<br\b[^>]*>/gi, " ")
    .replace(/<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g, "")
    .replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
      if (name.startsWith("#")) {
        const hex = name[1].toLowerCase() === "x";
        const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code)
          : "\ufffd";
      }
      return Object.hasOwn(entities, name.toLowerCase()) ? entities[name.toLowerCase()] : whole;
    })
    .replace(/\s+/g, " ").trim();
}

interface HtmlRow { cells: string[]; malformed: boolean; }

function readRows(table: string): { rows: HtmlRow[]; malformed: boolean } {
  const rows: HtmlRow[] = [];
  for (const row of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr\s*>/gi)) {
    const cells = [...row[1].matchAll(/<(td|th)\b((?:[^"'<>]|"[^"]*"|'[^']*')*)>([\s\S]*?)<\/\1\s*>/gi)];
    rows.push({
      cells: cells.map((cell) => cellText(cell[3])),
      malformed: cells.length !== (row[1].match(/<t[dh]\b/gi)?.length ?? 0) ||
        cells.length !== (row[1].match(/<\/t[dh]\s*>/gi)?.length ?? 0) ||
        cells.some((cell) => /\b(?:rowspan|colspan)\s*=/i.test(cell[2])),
    });
  }
  return {
    rows,
    malformed: rows.length !== (table.match(/<tr\b/gi)?.length ?? 0),
  };
}

/** Only an unambiguous queue table is accepted; never mistake an unknown layout for an empty queue. */
export function parseHtmlQueue(
  text: string,
  transportAliases: readonly string[],
  systemAliases: readonly string[],
): Record<string, string>[] {
  const clean = text.replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const normalize = (value: string) => value.toLowerCase().replace(/[\s-]/g, "_");
  const stack: { start: number; nested: boolean }[] = [];
  const candidates: { rows: HtmlRow[]; header: number; malformed: boolean }[] = [];
  for (const tag of clean.matchAll(/<\/?table\b(?:[^"'<>]|"[^"]*"|'[^']*')*>/gi)) {
    if (!tag[0].startsWith("</")) {
      if (stack.length) stack[stack.length - 1].nested = true;
      stack.push({ start: tag.index + tag[0].length, nested: false });
      continue;
    }
    const table = stack.pop();
    if (!table) throw new Error("HTML queue contains an unmatched table");
    if (table.nested) continue;
    const result = readRows(clean.slice(table.start, tag.index));
    const header = result.rows.findIndex(({ cells }) =>
      cells.some((cell) => transportAliases.includes(normalize(cell))) &&
      cells.some((cell) => systemAliases.includes(normalize(cell))));
    if (header >= 0) candidates.push({ ...result, header });
  }
  if (stack.length) throw new Error("HTML queue contains an unclosed table");
  if (!candidates.length) throw new Error("HTML queue header must include transport and target system columns");
  if (candidates.length > 1) throw new Error("HTML queue contains multiple matching tables");

  const { rows, header, malformed } = candidates[0];
  const headers = rows[header].cells;
  if (malformed || rows[header].malformed) throw new Error("HTML queue has malformed or merged columns");
  const keys = headers.map(normalize);
  if (keys.filter((key) => transportAliases.includes(key)).length !== 1 ||
      keys.filter((key) => systemAliases.includes(key)).length !== 1) {
    throw new Error("HTML queue has ambiguous transport or target system header columns");
  }
  const transportIndex = keys.findIndex((key) => transportAliases.includes(key));
  const records: Record<string, string>[] = [];
  for (const row of rows.slice(header + 1)) {
    if (row.malformed || row.cells.length !== headers.length) {
      throw new Error("HTML queue row does not match its header columns");
    }
    if (row.cells.every((cell, index) => cell === headers[index])) continue;
    if (row.cells.every((cell) => cell === "")) continue;
    if (!row.cells[transportIndex]) throw new Error("HTML queue row has no transport value");
    records.push(Object.fromEntries(headers.map((name, index) => [name, row.cells[index]])));
  }
  return records;
}
