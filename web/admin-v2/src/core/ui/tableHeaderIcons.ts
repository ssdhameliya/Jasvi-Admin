import type { IconKey } from './iconRegistry';

/**
 * Single centralized semantic icon resolver for every ErpDataTable column header.
 * Mirrors Jasvi-Desktop's IconFactory.applyTableHeaderIcon(...) so all 133+
 * tables across Admin v2 automatically render consistent theme-colored icons
 * without per-screen duplication (Rules 9 & 11).
 */
export function resolveTableHeaderIcon(columnId: string, headerLabel: string): IconKey | null {
  const id = columnId.trim().toLowerCase();
  const label = headerLabel.trim().toLowerCase();
  if (!label && !id) return null;
  if (id === '__select' || id === 'select' || label === 'select' || label === '✓') {
    return null;
  }

  const key = `${label} ${id}`;

  // Action column
  if (id === 'actions' || id === 'action' || label === 'actions' || label === 'action') {
    return 'settings';
  }
  // Row index
  if (label === '#' || id === 'lineno' || id === 'linenumber' || id === 'idx' || id === 'sr') {
    return 'tag';
  }
  // Comms
  if (key.includes('whatsapp') || key.includes('waha')) return 'whatsapp';
  if (key.includes('email') || key.includes('mail') || key.includes('recipient')) return 'email';
  if (key.includes('mobile') || key.includes('phone') || key.includes('contact no')) return 'phone';
  if (key.includes('subject') || key.includes('message') || key.includes('chat')) return 'chat';
  // Dates & time
  if (key.includes('time') || key.includes('attempt') || key.includes('retry') || key.includes('age') || key.includes('days')) return 'clock';
  if (key.includes('date') || key.includes('valid') || key.includes('due') || key.includes('period') || key.includes('created') || key.includes('updated')) return 'calendar';
  // Parties & users
  if (key.includes('supplier') || key.includes('vendor')) return 'supplier';
  if (key.includes('customer') || key.includes('buyer') || key.includes('party') || key.includes('consignee') || key.includes('client') || key.includes('person') || key.includes('user') || key.includes('member') || key.includes('end user')) return 'customer';
  if (key.includes('company') || key.includes('branch') || key.includes('organization')) return 'company';
  // Location & inventory
  if (key.includes('godown') || key.includes('warehouse') || key.includes('location') || key.includes('city') || key.includes('address')) return 'warehouse';
  if (key.includes('barcode') || key.includes('ean') || key.includes('qr')) return 'barcode';
  if (key.includes('stock') || key.includes('inventory')) return 'inventory';
  if (key.includes('item') || key.includes('product') || key.includes('unit') || key.includes('uom') || key.includes('qty') || key.includes('quantity') || key.includes('desc')) return 'item';
  // Dispatch & transport
  if (key.includes('vehicle') || key.includes('distance') || key.includes('dispatch') || key.includes('eway') || key.includes('e-way') || key.includes('challan') || key.includes('transport')) return 'challan';
  // Tax & GST
  if (key.includes('gstin') || key.includes('gst') || key.includes('igst') || key.includes('cgst') || key.includes('sgst') || key.includes('tax') || key.includes('tds') || key.includes('hsn') || key.includes('sac') || key.includes('cess') || key.includes('itc')) return 'tax';
  // Banking, accounting & ledgers
  if (key.includes('bank') || key.includes('account') || key.includes('ifsc') || key.includes('upi') || key.includes('chq') || key.includes('cheque')) return 'bank';
  if (key.includes('ledger') || key.includes('journal') || key.includes('voucher') || key.includes('tally')) return 'ledger';
  if (key.includes('recon') || key.includes('match') || key.includes('link')) return 'reconcile';
  // Money & balances
  if (key.includes('paid') || key.includes('received') || key.includes('credit') || key.includes('refund') || key.includes('payment')) return 'payment';
  if (key.includes('pending') || key.includes('balance') || key.includes('outstanding') || key.includes('debit') || key.includes('due amount') || key.includes('payable') || key.includes('receivable')) return 'wallet';
  if (key.includes('amount') || key.includes('total') || key.includes('value') || key.includes('price') || key.includes('rate') || key.includes('cost') || key.includes('profit') || key.includes('margin') || key.includes('fee') || key.includes('adj') || key.includes('₹')) return 'amount';
  // Documents & references
  if (key.includes('quotation') || key.includes('quote') || key.includes('converted')) return 'quotation';
  if (key.includes('return')) return 'return';
  if (key.includes('purchase') || key.includes('bill')) return 'purchase';
  if (key.includes('invoice') || key.includes('sales') || key.includes('order') || key.includes('doc')) return 'sales';
  if (key.includes('file') || key.includes('attach') || key.includes('format') || key.includes('pdf') || key.includes('size')) return 'attachment';
  if (key.includes('ref') || key.includes('code') || key.includes('batch') || key.includes('serial') || key.includes('id')) return 'audit';
  // Status, risk & governance
  if (key.includes('error') || key.includes('fail') || key.includes('risk') || key.includes('reason') || key.includes('diff') || key.includes('warning')) return 'warning';
  if (key.includes('security') || key.includes('lock') || key.includes('role') || key.includes('permission') || key.includes('key') || key.includes('license')) return 'security';
  if (key.includes('status') || key.includes('approval') || key.includes('accuracy') || key.includes('eligibility') || key.includes('verified') || key.includes('active')) return 'approve';
  if (key.includes('source') || key.includes('channel') || key.includes('module') || key.includes('category') || key.includes('type') || key.includes('group') || key.includes('mode')) return 'layers';
  if (key.includes('remark') || key.includes('note') || key.includes('detail') || key.includes('narration') || key.includes('result') || key.includes('summary')) return 'activity';

  return 'tag';
}
