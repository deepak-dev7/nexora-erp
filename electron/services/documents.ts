import { existsSync } from 'node:fs';
import { join } from 'node:path';
import PDFDocument from 'pdfkit';
import { format } from 'date-fns';
import { paymentName } from '../../shared/format';
import type { Invoice } from './transactions';
import type { Report } from './analytics';

export type Printable = {
  title: string; subtitle: string; notes: string[];
  headers: string[]; rows: (string | number)[][]; totals?: [string, string][];
};

export function invoiceDocument(sale: Invoice): Printable {
  const company = JSON.parse(sale.businessSnapshot) as { name: string; address: string; contact: string };
  const customer = JSON.parse(sale.customerSnapshot) as { name: string; address?: string; phone?: string };
  const cash = (amount: number) => sale.currency + ' ' + (amount / 100).toFixed(2);
  return {
    title: company.name, subtitle: 'Invoice ' + sale.invoice + (sale.status === 'CANCELLED' ? ' · CANCELLED' : ''),
    notes: [company.address, company.contact, 'Issued ' + format(sale.createdAt, 'dd MMM yyyy, HH:mm'), 'Bill to: ' + [customer.name, customer.address, customer.phone].filter(Boolean).join(' · '), 'Served by ' + sale.cashier.name, 'Payment recorded: ' + paymentName(sale.payment?.method ?? 'Unknown')].filter(Boolean),
    headers: ['Product', 'SKU', 'Qty', 'Unit price', 'Net line total'],
    rows: sale.items.map(item => [item.name, item.sku, item.quantity, cash(item.unitPrice), cash(item.net)]),
    totals: [['Subtotal', cash(sale.subtotal)], ['Discount', cash(sale.discount)], ['Tax (' + (sale.taxBps / 100) + '%)', cash(sale.tax)], ['Grand total', cash(sale.total)]],
  };
}

export function reportDocument(report: Report, from: string, to: string): Printable {
  const currentStock = ['Inventory Valuation', 'Low Stock'].includes(report.title);
  const date = currentStock ? 'Stock as of ' + format(new Date(), 'dd MMM yyyy') : from + ' to ' + to;
  return { title: report.title, subtitle: 'NEXORA ERP · Business report', notes: [date], headers: report.headers, rows: report.rows };
}

export async function createPdf(document: Printable) {
  const pdf = new PDFDocument({ size: 'A4', margin: 44 });
  const base = process.env.WINDIR;
  const windowsFont = base ? join(base, 'Fonts', 'Nirmala.ttf') : '';
  if (windowsFont && existsSync(windowsFont)) pdf.font(windowsFont);
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (chunk: Buffer) => chunks.push(chunk));
    pdf.once('end', () => resolve(Buffer.concat(chunks)));
    pdf.once('error', reject);
  });

  const margin = 44;
  const width = pdf.page.width - margin * 2;
  pdf.info.Title = document.title + ' | ' + document.subtitle;
  pdf.fontSize(23).fillColor('#101828').text(document.title);
  pdf.moveDown(0.35).fontSize(14).fillColor('#4F46E5').text(document.subtitle);
  pdf.moveDown(0.65).fontSize(10).fillColor('#475467');
  for (const note of document.notes) pdf.text(note);
  pdf.moveDown(1.25);

  const first = width * 0.32;
  const sizes = [first, ...document.headers.slice(1).map(() => (width - first) / (document.headers.length - 1))];
  function drawRow(row: (string | number)[], y: number, header = false) {
    let x = margin;
    const height = Math.max(17, ...row.map((cell, index) => pdf.heightOfString(String(cell), { width: sizes[index] - 16 }))) + 12;
    pdf.rect(margin, y, width, height).fill(header ? '#EEF2FF' : '#F9FAFB');
    pdf.fillColor(header ? '#3730A3' : '#101828');
    for (const [index, cell] of row.entries()) {
      pdf.text(String(cell), x + 8, y + 6, { width: sizes[index] - 16 });
      x += sizes[index];
    }
    return y + height + 2;
  }

  let y = drawRow(document.headers, pdf.y, true);
  for (const row of document.rows) {
    const height = Math.max(...row.map((cell, index) => pdf.heightOfString(String(cell), { width: sizes[index] - 16 }))) + 14;
    if (y + height > pdf.page.height - margin) {
      pdf.addPage();
      y = drawRow(document.headers, margin, true);
    }
    y = drawRow(row, y);
  }
  if (document.totals) {
    if (y + document.totals.length * 27 + 18 > pdf.page.height - margin) { pdf.addPage(); y = margin; }
    y += 14;
    for (const [label, value] of document.totals) {
      pdf.fillColor(label === 'Grand total' ? '#4F46E5' : '#101828').text(label, margin + width / 2, y, { width: width / 4 });
      pdf.text(value, margin + width * 0.75, y, { width: width / 4 - 4, align: 'right' });
      y += 24;
    }
  }
  pdf.end();
  return output;
}

function escapeHtml(value: string | number) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

export function printableHtml(document: Printable) {
  const { title, subtitle, notes, headers, rows, totals = [] } = document;
  const th = headers.map(value => '<th>' + escapeHtml(value) + '</th>').join('');
  const tr = rows.map(row => '<tr>' + row.map(value => '<td>' + escapeHtml(value) + '</td>').join('') + '</tr>').join('');
  const sum = totals.map(([label, value]) => '<p><b>' + escapeHtml(label) + '</b> ' + escapeHtml(value) + '</p>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>' + escapeHtml(title) +
    '</title><style>@page{margin:18mm}body{font:11pt system-ui;color:#101828}h1{margin:0}h2{color:#3730a3}p{margin:4px 0}table{width:100%;border-collapse:collapse;margin:24px 0}th,td{text-align:left;padding:9px;border-bottom:1px solid #d1d5db}th{background:#eef2ff}tr{break-inside:avoid}section{text-align:right;break-inside:avoid}</style></head><body><h1>' +
    escapeHtml(title) + '</h1><h2>' + escapeHtml(subtitle) + '</h2>' + notes.map(note => '<p>' + escapeHtml(note) + '</p>').join('') +
    '<table><thead><tr>' + th + '</tr></thead><tbody>' + tr + '</tbody></table><section>' + sum + '</section></body></html>';
}
