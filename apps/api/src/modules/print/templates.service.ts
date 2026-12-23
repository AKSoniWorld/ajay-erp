import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AuthUser, DEFAULT_INVOICE_TEMPLATE, InvoiceTemplateConfig, Paper, sanitizeTemplate } from '@ajay/shared';
import { calculate, toCustomerInvoice } from '../../engines/pricing.engine';
import { BranchesService } from '../branches/branches.service';
import { InvoiceTemplate } from './template.schema';
import { PdfService } from './pdf.service';

const oid = (s: any) => new Types.ObjectId(String(s));
export const GLOBAL = 'GLOBAL';
export type TemplateSource = 'BRANCH' | 'GLOBAL' | 'DEFAULT';

/**
 * Invoice templates. Reading is for printing (every invoice asks for its branch's template); changing needs `template.manage`:
 * the shop-wide template is for admins, a branch's own template for its owner or an admin. Everything saved passes sanitizeTemplate,
 * so nothing unsafe or oversized is ever stored, and the legally required parts of an invoice cannot be removed.
 */
@Injectable()
export class TemplatesService {
  constructor(@InjectModel(InvoiceTemplate.name) private model: Model<InvoiceTemplate>, private branches: BranchesService, private pdf: PdfService) {}

  private assertScope(scope: string, user: AuthUser) {
    if (scope === GLOBAL) { if (user.role !== 'ADMIN') throw new ForbiddenException('Only an admin can change the shop-wide template. Change your own branch\'s instead.'); return; }
    if (!Types.ObjectId.isValid(scope)) throw new BadRequestException('Unknown template');
    if (user.role !== 'ADMIN' && !user.branchIds.includes(scope)) throw new ForbiddenException('Branch access denied');
  }
  private safe(input: unknown): InvoiceTemplateConfig {
    try { return sanitizeTemplate(input); } catch (e: any) { throw new BadRequestException(e?.message ?? 'Invalid template'); }
  }

  /** The template to print a branch's invoices with: its own, else the shop-wide one, else the standard invoice. */
  async resolve(branchId?: string): Promise<{ config: InvoiceTemplateConfig; source: TemplateSource; version?: number }> {
    const keys = [...(branchId ? [branchId] : []), GLOBAL], docs = await this.model.find({ scopeKey: { $in: keys } }).lean();
    const doc = keys.map(k => docs.find(d => d.scopeKey === k)).find(Boolean);
    if (!doc) return { config: DEFAULT_INVOICE_TEMPLATE, source: 'DEFAULT' };
    try { return { config: sanitizeTemplate(doc.config), source: doc.scopeKey === GLOBAL ? 'GLOBAL' : 'BRANCH', version: doc.version }; }
    catch { return { config: DEFAULT_INVOICE_TEMPLATE, source: 'DEFAULT' }; }     // a damaged saved template must never stop an invoice from printing
  }
  async forBranch(branchId: string) { return (await this.resolve(branchId)).config; }

  /** What the user may edit: the shop-wide template (admin) and each branch they can see. */
  async list(user: AuthUser) {
    const [docs, branches] = await Promise.all([this.model.find().select('scopeKey version updatedAt').lean(), this.branches.list(user)]);
    const by = new Map(docs.map(d => [d.scopeKey, d]));
    const row = (scope: string, name: string) => ({ scope, name, customised: by.has(scope), version: by.get(scope)?.version, updatedAt: by.get(scope)?.updatedAt });
    return [...(user.role === 'ADMIN' ? [row(GLOBAL, 'All branches (shop-wide)')] : []), ...(branches as any[]).map(b => row(String(b._id), b.name))];
  }

  /** The template as it applies to a scope, with where it comes from — what the editor starts from. */
  async get(scope: string, user: AuthUser) {
    this.assertScope(scope, user);
    const r = await this.resolve(scope === GLOBAL ? undefined : scope);
    return { scope, source: r.source, own: scope === GLOBAL ? r.source === 'GLOBAL' : r.source === 'BRANCH', version: r.version, config: r.config };
  }

  async save(scope: string, input: unknown, user: AuthUser) {
    this.assertScope(scope, user);
    if (scope !== GLOBAL) await this.branches.findOne(scope);
    const config = this.safe(input);
    const doc = await this.model.findOneAndUpdate({ scopeKey: scope }, { $set: { config, branchId: scope === GLOBAL ? undefined : oid(scope), updatedBy: oid(user.id) }, $inc: { version: 1 }, $setOnInsert: { scopeKey: scope } }, { new: true, upsert: true });
    return { scope, version: doc.version, config };
  }

  /** Back to the standard invoice (or, for a branch, to the shop-wide template). */
  async reset(scope: string, user: AuthUser) {
    this.assertScope(scope, user);
    const r = await this.model.deleteOne({ scopeKey: scope });
    if (!r.deletedCount) throw new NotFoundException('That template was not customised');
    return this.get(scope, user);
  }

  /** A sample invoice drawn with the template being edited (nothing is saved). */
  async preview(input: { config: unknown; paper?: Paper; taxMode?: 'GST' | 'NON_GST'; branchId?: string }, user: AuthUser): Promise<Buffer> {
    const config = this.safe(input.config), taxMode = input.taxMode ?? 'GST';
    const branchId = input.branchId ?? (user.branchIds[0] ?? (await this.branches.list(user) as any[])[0]?._id);
    if (!branchId) throw new BadRequestException('No branch to show on the sample');
    if (input.branchId) this.assertScope(String(input.branchId), user);
    const b: any = await this.branches.findOne(String(branchId));
    const lines: any[] = [
      { name: 'Gold Chain 22K', sku: 'G-000123', metalValue: 7_000_000, making: 500_000, hsn: '7113', qty: 1, karat: 22, grossMg: 10_500, netMg: 10_000, ratePerGramPaise: 700_000, makingType: 'PER_GRAM', makingValue: 50_000, huids: ['AB12CD'] },
      { name: 'Silver Payal (pair)', sku: 'S-000045', metalValue: 612_345, making: 150_000, hsn: '7113', qty: 2, grossMg: 52_000, netMg: 50_000, ratePerGramPaise: 12_345, makingType: 'PERCENT', makingValue: 2450 },
    ];
    const r = calculate({ lines: lines.map(l => ({ name: l.name, sku: l.sku, metalValue: l.metalValue, making: l.making })), gstRatePct: taxMode === 'NON_GST' ? 0 : undefined } as any);
    const view: any = { ...toCustomerInvoice(r, lines, { customer: 'Sample Customer' }), document: { number: 'SAMPLE-0001', type: 'SALE', status: 'FINAL', date: new Date(), taxMode },
      branch: { name: b.name, address: b.address, gstin: b.gstin, state: b.state, whatsappNumber: b.whatsappNumber }, customer: { id: 'C-0001', name: 'Sample Customer', mobile: '9876543210' } };
    return this.pdf.render(this.pdf.invoiceDoc(view, false, input.paper ?? 'A4', config));
  }
}
