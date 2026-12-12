import type { BusinessProfile } from "@backend/models/types";

export type PdfQuotationData = {
  documentKind?: "quotation" | "invoice";
  quotationNumber: string;
  issueDate: string;
  validityDate: string;
  status: string;
  business: BusinessProfile;
  customer: {
    businessName: string;
    contactPerson: string;
    email: string;
    phone: string;
    gstin: string;
    billingAddress: string;
  };
  items: {
    productName: string;
    packaging: string;
    quantity: number;
    unit: string;
    unitPricePaise: number;
    gstRateBps: number;
    lineSubtotalPaise: number;
    lineTaxPaise: number;
    lineTotalPaise: number;
  }[];
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  freightPaise: number;
  totalPaise: number;
  paymentTerms: string;
  notes: string;
};

function escPdf(text: string): string {
  // Replace unsupported Unicode characters (e.g., ₹ or em-dash) with crisp ASCII equivalents for Helvetica Type1 encoding
  const normalized = text
    .replace(/₹/g, "INR ")
    .replace(/[–—]/g, "-")
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7E]/g, " ");
  return normalized.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function money(paise: number): string {
  const amount = (paise / 100).toFixed(2);
  const [whole, dec] = amount.split(".");
  // Indian number formatting with commas
  const sign = whole!.startsWith("-") ? "-" : "";
  const digits = whole!.replace("-", "");
  let formatted = digits;
  if (digits.length > 3) {
    const last3 = digits.slice(-3);
    const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    formatted = `${rest},${last3}`;
  }
  return `INR ${sign}${formatted}.${dec}`;
}

function wrapText(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const w of words) {
      if (!current) {
        current = w;
      } else if (current.length + 1 + w.length <= maxChars) {
        current += " " + w;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Generates a valid, standards-compliant PDF 1.4 binary document for a B2B quotation.
 * Page size: A4 (595 x 842 pt). Zero external dependencies.
 */
export function generateQuotationPdfBytes(data: PdfQuotationData): Uint8Array {
  const ops: string[] = [];

  const drawRect = (x: number, y: number, w: number, h: number, fillRgb?: [number, number, number], strokeRgb?: [number, number, number]) => {
    ops.push("q");
    if (fillRgb) ops.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg`);
    if (strokeRgb) ops.push(`${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG 0.6 w`);
    ops.push(`${x} ${y} ${w} ${h} re ${fillRgb && strokeRgb ? "B" : fillRgb ? "f" : "S"}`);
    ops.push("Q");
  };

  const drawText = (
    x: number,
    y: number,
    text: string,
    opts?: { size?: number; bold?: boolean; rgb?: [number, number, number] },
  ) => {
    const size = opts?.size ?? 9.5;
    const font = opts?.bold ? "/F2" : "/F1";
    const [r, g, b] = opts?.rgb ?? [0.12, 0.14, 0.12];
    ops.push(`BT ${font} ${size} Tf ${r} ${g} ${b} rg 1 0 0 1 ${x} ${y} Tm (${escPdf(text)}) Tj ET`);
  };

  const drawLine = (x1: number, y1: number, x2: number, y2: number, rgb: [number, number, number] = [0.82, 0.81, 0.77]) => {
    ops.push(`q ${rgb[0]} ${rgb[1]} ${rgb[2]} RG 0.7 w ${x1} ${y1} m ${x2} ${y2} l S Q`);
  };

  // Top Header Band (Deep Forest Olive)
  drawRect(0, 748, 595, 94, [0.11, 0.21, 0.15]);
  // Subtle Gold Accent Bar
  drawRect(0, 744, 595, 4, [0.76, 0.59, 0.22]);

  drawText(42, 806, data.business.legalName, { size: 19, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(
    42,
    788,
    `${data.business.addressLine1} ${data.business.addressLine2}`,
    { size: 8.5, rgb: [0.84, 0.86, 0.82] },
  );
  drawText(
    42,
    774,
    `${data.business.city}, ${data.business.state}, ${data.business.country} | Phone: ${data.business.phone} | Email: ${data.business.email}`,
    { size: 8.5, rgb: [0.84, 0.86, 0.82] },
  );
  drawText(
    42,
    759,
    `GSTIN: ${data.business.gstin}   |   FSSAI Reg. No.: ${data.business.fssai}`,
    { size: 8.5, bold: true, rgb: [0.91, 0.77, 0.42] },
  );

  // Right title badge
  const isInvoice = data.documentKind === "invoice";
  drawText(428, 806, isInvoice ? "GST TAX" : "COMMERCIAL", { size: 10, bold: true, rgb: [0.91, 0.77, 0.42] });
  drawText(428, 788, isInvoice ? "INVOICE" : "QUOTATION", { size: 17, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(428, 769, `Status: ${data.status}`, { size: 8.5, rgb: [0.84, 0.86, 0.82] });

  // Quotation / Invoice Metadata & Customer Box
  let y = 720;
  drawRect(42, y - 82, 252, 86, [0.98, 0.975, 0.955], [0.85, 0.84, 0.8]);
  drawRect(306, y - 82, 247, 86, [0.98, 0.975, 0.955], [0.85, 0.84, 0.8]);

  drawText(52, y - 10, isInvoice ? "BILL TO" : "QUOTATION FOR", { size: 8, bold: true, rgb: [0.16, 0.31, 0.21] });
  drawText(52, y - 25, data.customer.businessName, { size: 11, bold: true });
  drawText(52, y - 39, `Attn: ${data.customer.contactPerson}`, { size: 9 });
  drawText(52, y - 51, `Phone: ${data.customer.phone}${data.customer.email ? ` | ${data.customer.email}` : ""}`, { size: 8.2 });
  if (data.customer.gstin) {
    drawText(52, y - 63, `GSTIN: ${data.customer.gstin}`, { size: 8.5, bold: true });
  }
  const addrLines = wrapText(data.customer.billingAddress || "Address on file", 42).slice(0, 2);
  addrLines.forEach((line, i) => {
    drawText(52, y - (data.customer.gstin ? 75 : 64) - i * 10, line, { size: 8, rgb: [0.32, 0.34, 0.32] });
  });

  drawText(316, y - 10, "QUOTATION DETAILS", { size: 8, bold: true, rgb: [0.16, 0.31, 0.21] });
  drawText(316, y - 27, "Quotation No.:", { size: 9, rgb: [0.35, 0.37, 0.35] });
  drawText(412, y - 27, data.quotationNumber, { size: 9.5, bold: true });
  drawText(316, y - 43, "Issue Date:", { size: 9, rgb: [0.35, 0.37, 0.35] });
  drawText(412, y - 43, data.issueDate, { size: 9.5 });
  drawText(316, y - 59, "Valid Until:", { size: 9, rgb: [0.35, 0.37, 0.35] });
  drawText(412, y - 59, data.validityDate, { size: 9.5, bold: true });
  drawText(316, y - 75, "Currency:", { size: 9, rgb: [0.35, 0.37, 0.35] });
  drawText(412, y - 75, "INR (Indian Rupee)", { size: 9 });

  // Product Table Header
  y = 612;
  drawRect(42, y - 18, 511, 22, [0.11, 0.21, 0.15]);
  drawText(50, y - 10, "#", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(68, y - 10, "PRODUCT & PACKAGING", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(268, y - 10, "QTY", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(334, y - 10, "UNIT RATE", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(414, y - 10, "GST %", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });
  drawText(466, y - 10, "LINE TOTAL", { size: 8.5, bold: true, rgb: [0.98, 0.97, 0.94] });

  y -= 34;
  data.items.slice(0, 14).forEach((item, idx) => {
    if (idx % 2 === 1) {
      drawRect(42, y - 8, 511, 26, [0.985, 0.98, 0.965]);
    }
    drawText(50, y + 4, String(idx + 1), { size: 9 });
    drawText(68, y + 6, item.productName.slice(0, 34), { size: 9.2, bold: true });
    if (item.packaging) {
      drawText(68, y - 5, `Pack: ${item.packaging.slice(0, 36)}`, { size: 7.8, rgb: [0.4, 0.42, 0.4] });
    }
    drawText(268, y + 4, `${item.quantity} ${item.unit}`, { size: 8.8 });
    drawText(334, y + 4, money(item.unitPricePaise), { size: 8.8 });
    drawText(414, y + 4, `${(item.gstRateBps / 100).toFixed(2)}%`, { size: 8.8 });
    drawText(466, y + 4, money(item.lineTotalPaise), { size: 8.8, bold: true });
    drawLine(42, y - 8, 553, y - 8, [0.89, 0.88, 0.85]);
    y -= 28;
  });

  // Totals Summary Box
  y = Math.min(y - 10, 320);
  drawRect(326, y - 106, 227, 112, [0.98, 0.975, 0.955], [0.82, 0.81, 0.77]);
  const summaryRows: [string, string, boolean][] = [
    ["Subtotal (Excl. Tax)", money(data.subtotalPaise), false],
    ["Trade Discount", `- ${money(data.discountPaise)}`, false],
    ["Applicable GST (Tax)", money(data.taxPaise), false],
    ["Freight & Forwarding", money(data.freightPaise), false],
  ];
  let sy = y - 12;
  for (const [label, val] of summaryRows) {
    drawText(338, sy, label, { size: 9, rgb: [0.32, 0.34, 0.32] });
    drawText(456, sy, val, { size: 9, bold: true });
    sy -= 18;
  }
  drawLine(336, sy + 6, 543, sy + 6, [0.76, 0.59, 0.22]);
  drawText(338, sy - 10, "GRAND TOTAL", { size: 10.5, bold: true, rgb: [0.11, 0.21, 0.15] });
  drawText(456, sy - 10, money(data.totalPaise), { size: 10.5, bold: true, rgb: [0.11, 0.21, 0.15] });

  // Terms & Notes on Left
  drawText(42, y - 6, "PAYMENT & COMMERCIAL TERMS", { size: 8.5, bold: true, rgb: [0.16, 0.31, 0.21] });
  const termLines = wrapText(data.paymentTerms || "As per mutual commercial agreement.", 50).slice(0, 4);
  termLines.forEach((line, i) => {
    drawText(42, y - 22 - i * 12, line, { size: 8.5 });
  });
  if (data.notes) {
    const ny = y - 28 - termLines.length * 12;
    drawText(42, ny, "ADDITIONAL NOTES", { size: 8.5, bold: true, rgb: [0.16, 0.31, 0.21] });
    wrapText(data.notes, 50)
      .slice(0, 3)
      .forEach((line, i) => {
        drawText(42, ny - 14 - i * 11, line, { size: 8.2, rgb: [0.3, 0.32, 0.3] });
      });
  }

  // Authorized Signature Block
  drawLine(42, 118, 553, 118, [0.82, 0.81, 0.77]);
  drawText(42, 102, "For " + data.business.legalName, { size: 9.5, bold: true, rgb: [0.11, 0.21, 0.15] });
  drawText(42, 62, "____________________________________", { size: 9, rgb: [0.55, 0.55, 0.55] });
  drawText(42, 48, "Authorized Signatory", { size: 8.5, bold: true });

  drawText(350, 102, "Customer Acceptance", { size: 9.5, bold: true, rgb: [0.11, 0.21, 0.15] });
  drawText(350, 62, "____________________________________", { size: 9, rgb: [0.55, 0.55, 0.55] });
  drawText(350, 48, "Stamp & Signature / Date", { size: 8.5 });

  drawText(
    42,
    24,
    `System-generated quotation by ${data.business.legalName} | GSTIN ${data.business.gstin} | FSSAI ${data.business.fssai}`,
    { size: 7.5, rgb: [0.48, 0.5, 0.48] },
  );

  const streamContent = ops.join("\n");
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `6 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
  ];

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const parts: Uint8Array[] = [encoder.encode(header)];
  const offsets: number[] = [];
  let offset = parts[0]!.length;

  for (const obj of objects) {
    offsets.push(offset);
    const bytes = encoder.encode(obj);
    parts.push(bytes);
    offset += bytes.length;
  }

  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (const off of offsets) {
    xrefLines.push(`${String(off).padStart(10, "0")} 00000 n \n`);
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(encoder.encode(xrefLines.join("") + trailer));

  const totalLength = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}
