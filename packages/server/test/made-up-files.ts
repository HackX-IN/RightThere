import { crc32, deflateSync } from "node:zlib";

/** A picture made of numbers: a sky, a sun and a platform. */
export function madeUpPhoto(width = 480, height = 320) {
  const rows = Buffer.alloc(height * (width * 3 + 1));
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sun = (x - width * 0.7) ** 2 + (y - height * 0.35) ** 2 < (height * 0.13) ** 2;
      const ground = y > height * 0.7;
      const line = ground && Math.abs(y - height * 0.8) < 4;
      const color =
        sun || line ? [255, 214, 102] : ground ? [70, 74, 92] : [120 + y / 3, 160 + y / 5, 235];
      rows.set(color, y * (width * 3 + 1) + 1 + x * 3);
    }
  }
  const part = (name: string, body: Buffer) => {
    const named = Buffer.concat([Buffer.from(name, "latin1"), body]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(body.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  // Eight bits for each of red, green and blue.
  head.set([8, 2, 0, 0, 0], 8);
  const data = Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    part("IHDR", head),
    part("IDAT", deflateSync(rows)),
    part("IEND", Buffer.alloc(0)),
  ]);
  return { name: "platform.png", type: "image/png" as const, data };
}

/** One page with one line of text. */
export function madeUpPdf() {
  const text = "BT /F1 24 Tf 60 740 Td (Lisbon, Friday 9:12, coach 3, seat 42) Tj ET";
  let pdf = "%PDF-1.4\n";
  const starts: number[] = [];
  for (const [index, body] of [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ].entries()) {
    starts.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  }
  const table = starts.map((at) => `${String(at).padStart(10, "0")} 00000 n \n`).join("");
  const end = `xref\n0 6\n0000000000 65535 f \n${table}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;
  return {
    name: "Ticket Lisbon.pdf",
    type: "application/pdf" as const,
    data: Buffer.from(pdf + end, "latin1"),
  };
}
