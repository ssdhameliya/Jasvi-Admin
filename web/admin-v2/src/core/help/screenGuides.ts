export interface ScreenGuide {
  title: string;
  subtitle: string;
  steps: readonly { heading: string; detail: string }[];
}

const DEFAULT_GUIDE: ScreenGuide = {
  title: 'Workspace Quick Guide',
  subtitle: 'Common ERP shortcuts and safe operating tips',
  steps: [
    { heading: 'Search & Jump', detail: 'Press Ctrl+K anywhere to search invoices, parties, items, or jump straight to a screen.' },
    { heading: 'Maker / Checker Safety', detail: 'HTTP 202 notices mean a sensitive action was staged safely for Checker approval before live posting.' },
    { heading: 'Row Actions', detail: 'Click any row to inspect full details, linked documents, GL posting flow, and audit history.' },
    { heading: 'Shortcuts', detail: 'Press Ctrl+B to pin/auto-hide the navigation sidebar, Esc to close dialogs, and F1 for shortcuts.' },
  ],
};

export const SCREEN_GUIDES: Record<string, ScreenGuide> = {
  dashboard: {
    title: 'Dashboard Guide',
    subtitle: 'Executive KPIs and live operational alerts',
    steps: [
      { heading: 'KPI Cards', detail: 'Monitor sales, purchases, receivables, payables, and pending Maker/Checker items in real time.' },
      { heading: 'Quick Actions', detail: 'Use the top-bar New Sale button or left sidebar to jump into daily workflows.' },
      { heading: 'Global Search', detail: 'Use Ctrl+K to resolve any invoice, return, voucher, or party instantly.' },
    ],
  },
  sales: {
    title: 'Sales Register Guide',
    subtitle: 'Manage GST invoices, payments, returns, and dispatch',
    steps: [
      { heading: 'Inspect & Postings', detail: 'Click any invoice to view line items, margins, linkages, GL posting flow, and payment history.' },
      { heading: 'Payments & Multi-Bill', detail: 'Record single or multi-bill customer receipts with proof uploads and email/WhatsApp advice.' },
      { heading: 'Returns & Credit Notes', detail: 'Launch Create Sales Return directly from eligible invoices with live stock & GST profile preview.' },
    ],
  },
  'sale-editor': {
    title: 'Create / Edit Sale Invoice Guide',
    subtitle: 'GST calculation, godown allocation, and credit checks',
    steps: [
      { heading: 'Customer & Godown', detail: 'Select the customer and warehouse first so GST place-of-supply and stock checks stay accurate.' },
      { heading: 'Line Entry', detail: 'Use item lookup, discounts, and GST %. Negative-margin lines prompt a confirmation warning.' },
      { heading: 'Additional Charges', detail: 'Add freight or packing via the charges panel; tax recalculates live before saving.' },
    ],
  },
  purchases: {
    title: 'Purchase Register Guide',
    subtitle: 'Manage supplier bills, payments, returns, and ITC',
    steps: [
      { heading: 'Approval & Lock', detail: 'Approve pending bills before recording payments or returns; financially settled bills stay protected.' },
      { heading: 'Safe Cancellation', detail: 'Cancel/Delete actions use semantic confirmation dialogs and preserve full backend audit trails.' },
      { heading: 'Reconciliation', detail: 'Jump directly to Purchase Recon, E-Way Bill, or Posting Flow from row actions.' },
    ],
  },
  'sales-returns': {
    title: 'Sales Returns Guide',
    subtitle: 'Handle approvals, restocking, refunds, and credit note offsets',
    steps: [
      { heading: 'Approval Workflow', detail: 'Pending returns can be Approved, Rejected, Returned for Revision, or Withdrawn.' },
      { heading: 'Full Refund Workspace', detail: 'Open the Refund Workspace to record partial/full refunds, attach proof (≤ 25 MB), and transmit advice.' },
      { heading: 'Quick Apply', detail: 'Offset approved returns against unpaid customer invoices in FIFO order.' },
    ],
  },
  'purchase-returns': {
    title: 'Purchase Returns Guide',
    subtitle: 'Supplier returns, debit notes, and refund tracking',
    steps: [
      { heading: 'Return Creation', detail: 'Select a purchase bill and use the 11-column editor with live Posting Profile preview.' },
      { heading: 'Refund & Proof Lock', detail: 'Bank-reconciled refunds lock proof removal automatically for audit integrity.' },
      { heading: 'Quick Apply', detail: 'Offset approved purchase returns against outstanding supplier bills.' },
    ],
  },
  reports: {
    title: 'Reports Hub Guide',
    subtitle: 'Live analytical reports and automated schedules',
    steps: [
      { heading: 'Run Any Report', detail: 'Pick a definition from the Catalog to open the interactive Report Viewer with dynamic filters.' },
      { heading: 'Drill-Down', detail: 'Click report rows with a reference number to open the underlying invoice or voucher directly.' },
      { heading: 'Exports & Schedules', detail: 'Export CSV/Excel/PDF or manage recurring schedules and execution history.' },
    ],
  },
  'backup-restore': {
    title: 'Backup & Safe Rollback Guide',
    subtitle: 'Server database backups and snapshot recovery',
    steps: [
      { heading: 'Create & Validate', detail: 'Trigger manual or scheduled `.pgbackup` snapshots and validate integrity before restoring.' },
      { heading: 'Safe Rollback', detail: 'Use Stage Restore with explicit RESTORE confirmation. Workstation binary rollbacks remain local to Desktop.' },
    ],
  },
  settings: {
    title: 'Settings Guide',
    subtitle: 'Company branding, taxation, email/WA templates, and policies',
    steps: [
      { heading: 'Top-Level Parity', detail: 'Every tab aligns with Jasvi-Desktop Settings, controlling both Desktop and Web Admin v2.' },
      { heading: 'Public Branding', detail: 'Company name, tagline, contact footer, and wallpaper opacity apply on Login and Workspace.' },
    ],
  },
};

export function getScreenGuide(viewId: string): ScreenGuide {
  return SCREEN_GUIDES[viewId] ?? DEFAULT_GUIDE;
}
