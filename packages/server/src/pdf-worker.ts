// Reads one PDF beside the app (see `pdfText`), and sends back its words or nothing.
import { parentPort, workerData } from "node:worker_threads";
import { getDocumentProxy } from "unpdf";

const { bytes, maxChars, maxPages } = workerData as {
  bytes: Uint8Array;
  maxChars: number;
  maxPages: number;
};

try {
  const pdf = await getDocumentProxy(new Uint8Array(bytes), { verbosity: 0 });
  let text = "";
  const last = Math.min(pdf.numPages, maxPages);
  let number = 1;
  for (; number <= last && text.length < maxChars; number++) {
    const { items } = await (await pdf.getPage(number)).getTextContent();
    const words = items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : ""));
    text += `[Page ${number} of ${pdf.numPages}]\n${words.join("")}\n\n`;
  }
  if (number <= pdf.numPages) text += "[The rest of this PDF is too long to read.]";
  else if (!text.replace(/\[Page \d+ of \d+\]/g, "").trim()) {
    text = `This PDF has ${pdf.numPages} pages with no text in them. They may be scanned pictures.`;
  }
  parentPort?.postMessage(text);
} catch {
  parentPort?.postMessage(null);
}
