import { Injectable, Logger } from '@nestjs/common';
import { existsSync } from 'fs';
import { join } from 'path';
import type { InvoiceTemplateConfig } from '@ajay/shared';
import { env } from '../../config';
import { buildInvoiceDoc, buildReceiptDoc, Paper, ReceiptData } from './docs';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PdfPrinter = require('pdfmake');

/** Fira Sans (free, SIL Open Font License) comes with the server, so the ₹ sign prints also where no fonts can be installed. Same place from src/ and from dist/. */
const OWN_FONTS = join(__dirname, '../../../assets/fonts');

/**
 * Uses Noto Sans when it is installed on the server, else the Fira Sans that comes with the program: both have the ₹ sign.
 * If even those files are missing it falls back to the built-in Helvetica and prints "Rs.": documents always render.
 */
@Injectable()
export class PdfService {
  private readonly log = new Logger(PdfService.name);
  readonly font: string;
  readonly symbol: string;
  private printer: any;

  constructor() {
    const found = [{ name: 'NotoSans', dir: env.PDF_FONT_DIR }, { name: 'FiraSans', dir: OWN_FONTS }].map(f => ({ name: f.name, regular: join(f.dir, `${f.name}-Regular.ttf`), bold: join(f.dir, `${f.name}-Bold.ttf`) }))
      .find(f => existsSync(f.regular) && existsSync(f.bold));
    this.font = found?.name ?? 'Helvetica';
    this.symbol = found ? '₹' : 'Rs.';
    if (!found) this.log.warn(`No font files in ${env.PDF_FONT_DIR} or ${OWN_FONTS}; PDFs will show "Rs." instead of ₹`);
    this.printer = new PdfPrinter(found
      ? { [found.name]: { normal: found.regular, bold: found.bold, italics: found.regular, bolditalics: found.bold } }
      : { Helvetica: { normal: 'Helvetica', bold: 'Helvetica-Bold', italics: 'Helvetica-Oblique', bolditalics: 'Helvetica-BoldOblique' } });
  }

  private get opts() { return { symbol: this.symbol, font: this.font }; }
  invoiceDoc(view: any, draft = false, paper?: Paper, template?: Partial<InvoiceTemplateConfig>) { return buildInvoiceDoc(view, { ...this.opts, draft, paper, template }); }
  receiptDoc(r: ReceiptData, paper?: Paper) { return buildReceiptDoc(r, { ...this.opts, paper }); }

  render(def: any): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = this.printer.createPdfKitDocument(def);
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
      doc.end();
    });
  }
}
