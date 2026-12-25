/** Rows of a CSV text. Quoted cells may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some((value) => value !== "")) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const letter = text[i] ?? "";
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (letter === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (letter === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (letter === "\n") endRow();
    else if (letter !== "\r") cell += letter;
  }
  endRow();
  return rows;
}

/**
 * Excel and Sheets run a cell that starts like a formula, and the text of a table may come from
 * anyone. A quote before it keeps it text. Plain numbers such as -5 stay numbers.
 */
export const safeCell = (cell: string) =>
  /^\s*[=+\-@\t\r]/.test(cell) && !/^\s*[-+]?\d[\d.,]*%?$/.test(cell) ? `'${cell}` : cell;

/** A CSV text that is safe to open in a spreadsheet. */
export const toCsv = (rows: string[][]) =>
  rows
    .map((row) =>
      row
        .map(safeCell)
        .map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell))
        .join(","),
    )
    .join("\r\n");
