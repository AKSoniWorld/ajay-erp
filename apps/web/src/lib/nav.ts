import type { Permission, Role } from '@ajay/shared';
import { hasPermission } from '@ajay/shared';
import { ArrowLeftRight, BadgePercent, BarChart3, BellRing, BookOpen, Boxes, Building2, ClipboardList, Coins, FileText, Gem, Hammer, HardDrive, Landmark, LayoutDashboard, MessageSquare, PiggyBank, QrCode, Receipt, RefreshCw, ScrollText, Star, Tags, Truck, UserCog, Users } from 'lucide-react';
//import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';

//export interface NavItem { to: string; label: string; icon: ComponentType<{ size?: number }>; perm?: Permission; roles?: Role[]; hint?: string }
export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  perm?: Permission;
  roles?: Role[];
  hint?: string;
}

export interface NavGroup { title: string; items: NavItem[] }

/** Grouped by what the person is doing, not by how the system is built. */
export const NAV: NavGroup[] = [
  { title: 'Today', items: [{ to: '/', label: 'Home', icon: LayoutDashboard }] },
  { title: 'Sell', items: [
    { to: '/pos', label: 'New bill', icon: Receipt, perm: 'invoice.create', hint: 'F1' },
    { to: '/invoices', label: 'Bills', icon: FileText, perm: 'invoice.create' },
    { to: '/orders', label: 'Custom orders', icon: ClipboardList, perm: 'invoice.create' },
    { to: '/customers', label: 'Customers', icon: Users, perm: 'invoice.create' },
    { to: '/dairy', label: 'Dairy savings', icon: PiggyBank, perm: 'dairy.collect' },
    { to: '/gold', label: 'Gold entitlements', icon: Coins, perm: 'gold.convert' },
    { to: '/raw-metal', label: 'Raw metal', icon: Coins, roles: ['ADMIN', 'OWNER'] },
    { to: '/diamonds', label: 'Diamonds', icon: Gem, perm: 'diamond.manage' },
    { to: '/loans', label: 'Loans', icon: Landmark, perm: 'loan.manage' },
    { to: '/reminders', label: 'Reminders', icon: BellRing, perm: 'invoice.create' }] },
  { title: 'Stock', items: [
    { to: '/products', label: 'Products', icon: Gem, perm: 'product.read' },
    { to: '/categories', label: 'Categories', icon: Tags, perm: 'product.write' },
    { to: '/inventory', label: 'Stock by branch', icon: Boxes, perm: 'product.read' },
    { to: '/transfers', label: 'Transfers', icon: ArrowLeftRight, perm: 'transfer.create' },
    { to: '/suppliers', label: 'Suppliers & purchases', icon: Truck, perm: 'supplier.manage' },
    { to: '/karigar', label: 'Karigars', icon: Hammer, perm: 'karigar.manage' }] },
  { title: 'Money', items: [
    { to: '/rates', label: 'Rates', icon: Coins },
    { to: '/making-charge', label: 'Making charge', icon: Hammer, roles: ['ADMIN', 'OWNER'] },
    { to: '/discount-limit', label: 'Staff discount limit', icon: BadgePercent, roles: ['ADMIN', 'OWNER'] },
    { to: '/upi', label: 'UPI ID for the QR', icon: QrCode, roles: ['ADMIN', 'OWNER'] },
    { to: '/daybook', label: 'Day book & cash', icon: BookOpen, roles: ['ADMIN', 'OWNER'] },
    { to: '/reports', label: 'Reports', icon: BarChart3, perm: 'report.view' }] },
  { title: 'Admin', items: [
    { to: '/branches', label: 'Branches', icon: Building2, perm: 'branch.manage' },
    { to: '/users', label: 'Staff', icon: UserCog, perm: 'user.manage' },
    { to: '/templates', label: 'Invoice template', icon: FileText, perm: 'template.manage' },
    { to: '/system', label: 'Backups & system', icon: HardDrive, roles: ['ADMIN'] },
    { to: '/messages', label: 'Messages (SMS)', icon: MessageSquare, perm: 'message.send' },
    { to: '/loyalty', label: 'Loyalty points', icon: Star, perm: 'loyalty.adjust' },
    { to: '/sync', label: 'Sync review', icon: RefreshCw, roles: ['ADMIN', 'OWNER'] },
    { to: '/audit', label: 'Audit trail', icon: ScrollText, perm: 'audit.view' }] },
];

export const canSee = (i: NavItem, role: Role) => (!i.perm || hasPermission(role, i.perm)) && (!i.roles || i.roles.includes(role));
export const visibleNav = (role: Role): NavGroup[] =>
  NAV.map(g => ({ ...g, items: g.items.filter(i => canSee(i, role)) })).filter(g => g.items.length);
