export const ROLES = ['ADMIN', 'OWNER', 'STAFF'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'branch.manage', 'user.manage', 'rate.set', 'rate.branch.set', 'audit.view', 'dashboard.ho',
  'report.view', 'report.all',
  'product.read', 'product.write', 'inventory.write',
  'invoice.create', 'invoice.finalize', 'invoice.void', 'invoice.rate.edit', 'exchange.edit',
  'transfer.create', 'transfer.approve',
  'dairy.create', 'dairy.collect', 'dairy.adjust',
  'gold.convert', 'gold.redeem', 'gold.reverse',
  'supplier.manage',
  'message.send', 'message.configure', 'loyalty.adjust', 'loan.manage', 'karigar.manage', 'cash.entry', 'cash.close', 'template.manage', 'diamond.manage', 'metal.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ADMIN_ONLY: Permission[] = ['branch.manage', 'user.manage', 'rate.set', 'audit.view',
  'dashboard.ho', 'report.all', 'dairy.adjust', 'gold.reverse', 'message.configure', 'loyalty.adjust'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  ADMIN: PERMISSIONS,
  OWNER: PERMISSIONS.filter(p => !ADMIN_ONLY.includes(p)),
  STAFF: ['invoice.create', 'invoice.finalize', 'product.read', 'dairy.collect', 'report.view'],
};

export const hasPermission = (role: Role, p: Permission) => ROLE_PERMISSIONS[role].includes(p);

export interface AuthUser { id: string; name: string; role: Role; branchIds: string[] }

export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;
/** Income-tax PAN: 5 letters, 4 digits, 1 letter (capitals). */
export const PAN_REGEX = /^[A-Z]{5}\d{4}[A-Z]$/;
export const GSTIN_REGEX = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/;

/** The address of a photo that was uploaded to the server. */
export const PHOTO_URL = /^\/api\/v1\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;

/** Paper for bills and receipts. 80MM = the roll of a thermal receipt printer. */
export const PAPERS = ['A4', 'A5', '80MM'] as const;
export type Paper = (typeof PAPERS)[number];

export * from './catalogue';
export * from './loan';
export * from './money-in';
export * from './new-item';
export * from './pricing';
export * from './returns';
export * from './offline';
export * from './invoice-template';
export * from './whatsapp';
