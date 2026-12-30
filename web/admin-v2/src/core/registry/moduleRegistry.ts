import type { IconKey } from '../ui/iconRegistry';
import type { PermissionModuleKey } from '../auth/permissions';

export interface ModuleCapabilities {
  audit?: boolean;
  attachments?: boolean;
  officialPdf?: boolean;
  exportable?: boolean;
  comms?: boolean;
  savedViews?: boolean;
  makerChecker?: boolean;
}

export interface ModuleManifest {
  id: string;
  title: string;
  group: string;
  icon: IconKey;
  route: string;
  permission?: PermissionModuleKey;
  flag?: string;
  capabilities?: ModuleCapabilities;
}

export const MODULE_REGISTRY: readonly ModuleManifest[] = [
  { id: 'ui-kit', title: 'UI Kit Sandbox', group: 'Platform', icon: 'layers', route: '/dev/ui-kit' },
  { id: 'dashboard', title: 'Dashboard', group: 'Insights', icon: 'dashboard', route: '/dashboard', permission: 'DASHBOARD' },
  {
    id: 'sales',
    title: 'Sales Register',
    group: 'Sales & CRM',
    icon: 'sales',
    route: '/sales',
    permission: 'SALES',
    capabilities: { audit: true, attachments: true, officialPdf: true, exportable: true, comms: true, savedViews: true, makerChecker: true },
  },
  { id: 'quotations', title: 'Quotations', group: 'Sales & CRM', icon: 'quotation', route: '/quotations', permission: 'QUOTATION', capabilities: { makerChecker: true, officialPdf: true } },
  { id: 'customers', title: 'Customers', group: 'Sales & CRM', icon: 'customer', route: '/customers', permission: 'CUSTOMERS', capabilities: { audit: true, exportable: true } },
  { id: 'purchases', title: 'Purchases', group: 'Operations', icon: 'purchase', route: '/purchases', permission: 'PURCHASE', capabilities: { audit: true, attachments: true, makerChecker: true } },
  { id: 'inventory', title: 'Inventory & Godowns', group: 'Operations', icon: 'warehouse', route: '/inventory', permission: 'INVENTORY', capabilities: { exportable: true, makerChecker: true } },
  { id: 'maker-checker', title: 'Approvals Center', group: 'Governance', icon: 'makerChecker', route: '/approvals', capabilities: { audit: true } },
  { id: 'banking', title: 'Banking & Recon', group: 'Finance', icon: 'bank', route: '/banking', permission: 'BANK_STATEMENT' },
  { id: 'gl', title: 'General Ledger', group: 'Finance', icon: 'ledger', route: '/gl', permission: 'GENERAL_LEDGER', flag: 'module.gl.enabled' },
  { id: 'gst', title: 'GST & E-Way', group: 'Compliance', icon: 'tax', route: '/gst', permission: 'GST_COMPLIANCE', flag: 'module.gst.enabled' },
  { id: 'tally', title: 'Bill to Tally', group: 'Compliance', icon: 'transfer', route: '/tally', permission: 'TALLY', capabilities: { makerChecker: true } },
  { id: 'chat', title: 'Team Chat', group: 'Collaboration', icon: 'chat', route: '/chat' },
  { id: 'ai', title: 'AI Assistant', group: 'Collaboration', icon: 'ai', route: '/ai' },
  { id: 'settings', title: 'Settings', group: 'Administration', icon: 'settings', route: '/settings', permission: 'SETTINGS' },
  { id: 'audit', title: 'Global Audit', group: 'Governance', icon: 'audit', route: '/audit', permission: 'AUDIT' },
];

export function findModule(id: string): ModuleManifest | undefined {
  return MODULE_REGISTRY.find((m) => m.id === id);
}
