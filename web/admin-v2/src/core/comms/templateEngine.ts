/**
 * Central Settings-driven Email & WhatsApp Template, Format & Routing Engine.
 * Exact 1:1 mirror of Jasvi-Desktop shared NotificationTemplateCatalog.java.
 *
 * Safe application_setting keys (zero forbidden words: password/secret/token/credential):
 * - email.format.mode ('HTML' | 'STANDARD')
 * - email.template.<key>.subject / .body / .format / .attachSignature
 * - whatsapp.template.<key>.body / .attachSignature
 * - email.default.cc / email.default.bcc
 * - email.activityRouting.enabled / email.profile.<DEPT>.*
 */

export const EMAIL_FORMAT_MODE_KEY = 'email.format.mode';
export const EMAIL_TEMPLATE_PREFIX = 'email.template.';
export const WHATSAPP_TEMPLATE_PREFIX = 'whatsapp.template.';

export type EmailFormatMode = 'INHERIT' | 'HTML' | 'STANDARD';
export type SignatureAttachMode = 'INHERIT' | 'ON' | 'OFF';

export type TemplateCategory =
  | 'Business Documents & Settlements'
  | 'Collections & Statutory GST'
  | 'Authentication, Lockout & Recovery (Admin)'
  | 'Scheduled Reports, Briefings & System (Admin)'
  | 'Platform Licensing & Security Alerts (Super Admin)';

export interface TemplateSpec {
  key: string;
  displayName: string;
  category: TemplateCategory;
  department: 'SALES' | 'QUOTATION' | 'PURCHASE' | 'RETURNS' | 'ACCOUNTS';
  supportsEmail: boolean;
  supportsWhatsapp: boolean;
  adminOnly: boolean;
  tokens: readonly string[];
  defaultEmailSubject: string;
  defaultEmailBody: string;
  defaultWhatsappBody: string;
}

export const TEMPLATE_CATALOG: readonly TemplateSpec[] = [
  {
    key: 'sale',
    displayName: 'Sales Invoice',
    category: 'Business Documents & Settlements',
    department: 'SALES',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CustomerName}', '{DocumentNo}', '{DocumentDate}', '{DueDate}', '{TotalAmount}', '{PaidAmount}', '{BalanceAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Sales Invoice {DocumentNo} from {CompanyName}',
    defaultEmailBody: 'Dear {CustomerName},\n\nPlease find attached your sales invoice {DocumentNo} dated {DocumentDate}.\n\nInvoice Summary:\n• Invoice Number: {DocumentNo}\n• Invoice Date: {DocumentDate}\n• Due Date: {DueDate}\n• Total Amount: {TotalAmount}\n• Paid: {PaidAmount}\n• Balance Due: {BalanceAmount}\n\nThank you for your business.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}*\nSales Invoice: *{DocumentNo}*\nCustomer: {CustomerName}\nDate: {DocumentDate}\nAmount: *{TotalAmount}*\nBalance Due: {BalanceAmount}\n\nThank you for your business.',
  },
  {
    key: 'quote',
    displayName: 'Quotation',
    category: 'Business Documents & Settlements',
    department: 'QUOTATION',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CustomerName}', '{DocumentNo}', '{DocumentDate}', '{DueDate}', '{TotalAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Quotation {DocumentNo} from {CompanyName}',
    defaultEmailBody: 'Dear {CustomerName},\n\nThank you for your enquiry. Please find attached our quotation {DocumentNo} dated {DocumentDate} for {TotalAmount} (Valid upto: {DueDate}).\n\nPlease let us know if you need any clarification.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}*\nQuotation: *{DocumentNo}*\nCustomer: {CustomerName}\nDate: {DocumentDate}\nValid Upto: {DueDate}\nAmount: *{TotalAmount}*',
  },
  {
    key: 'purchase',
    displayName: 'Purchase Order / Bill',
    category: 'Business Documents & Settlements',
    department: 'PURCHASE',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{SupplierName}', '{DocumentNo}', '{DocumentDate}', '{DueDate}', '{TotalAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Purchase Order {DocumentNo} from {CompanyName}',
    defaultEmailBody: 'Dear {SupplierName},\n\nPlease find attached Purchase Order / Bill {DocumentNo} dated {DocumentDate} for {TotalAmount}.\n\nKindly confirm receipt and delivery schedule.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}*\nPurchase Order: *{DocumentNo}*\nSupplier: {SupplierName}\nDate: {DocumentDate}\nAmount: *{TotalAmount}*',
  },
  {
    key: 'payment',
    displayName: 'Payment Receipt',
    category: 'Business Documents & Settlements',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{PartyName}', '{DocumentNo}', '{DocumentDate}', '{TotalAmount}', '{PaymentMode}', '{ReferenceNo}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Payment Receipt {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {PartyName},\n\nWe acknowledge receipt of {TotalAmount} on {DocumentDate} via {PaymentMode} (Ref: {ReferenceNo}) against {DocumentNo}.\n\nThank you for the timely payment.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName} — Payment Receipt*\nReceived *{TotalAmount}* on {DocumentDate}\nMode: {PaymentMode} • Ref: {ReferenceNo}\nAgainst: *{DocumentNo}*',
  },
  {
    key: 'purchase_remittance',
    displayName: 'Supplier Remittance Advice',
    category: 'Business Documents & Settlements',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{SupplierName}', '{DocumentNo}', '{DocumentDate}', '{TotalAmount}', '{PaymentMode}', '{ReferenceNo}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Remittance Advice {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {SupplierName},\n\nWe have remitted {TotalAmount} on {DocumentDate} via {PaymentMode} (Ref: {ReferenceNo}) against {DocumentNo}.\n\nPlease share acknowledgement.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName} — Remittance Advice*\nPaid *{TotalAmount}* on {DocumentDate}\nMode: {PaymentMode} • Ref: {ReferenceNo}\nBill: *{DocumentNo}*',
  },
  {
    key: 'refund_confirmation',
    displayName: 'Refund Settlement Confirmation',
    category: 'Business Documents & Settlements',
    department: 'RETURNS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{PartyName}', '{DocumentNo}', '{DocumentDate}', '{TotalAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Refund Confirmation {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {PartyName},\n\nYour refund of {TotalAmount} for return {DocumentNo} dated {DocumentDate} has been processed.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName} — Refund Processed*\nRef: *{DocumentNo}*\nAmount: *{TotalAmount}*\nDate: {DocumentDate}',
  },
  {
    key: 'sales_return',
    displayName: 'Sales Return / Credit Note',
    category: 'Business Documents & Settlements',
    department: 'RETURNS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CustomerName}', '{DocumentNo}', '{DocumentDate}', '{TotalAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Sales Return / Credit Note {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {CustomerName},\n\nPlease find attached Sales Return / Credit Note {DocumentNo} dated {DocumentDate} for {TotalAmount}.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}*\nSales Return / Credit Note: *{DocumentNo}*\nCustomer: {CustomerName}\nAmount: *{TotalAmount}*',
  },
  {
    key: 'purchase_return',
    displayName: 'Purchase Return / Debit Note',
    category: 'Business Documents & Settlements',
    department: 'RETURNS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{SupplierName}', '{DocumentNo}', '{DocumentDate}', '{TotalAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Purchase Return / Debit Note {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {SupplierName},\n\nPlease find attached Purchase Return / Debit Note {DocumentNo} dated {DocumentDate} for {TotalAmount}.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}*\nPurchase Return / Debit Note: *{DocumentNo}*\nSupplier: {SupplierName}\nAmount: *{TotalAmount}*',
  },
  {
    key: 'enquiry_client_ack',
    displayName: 'Enquiry Acknowledgement',
    category: 'Collections & Statutory GST',
    department: 'QUOTATION',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CustomerName}', '{DocumentNo}', '{DocumentDate}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Thank you for your enquiry {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {CustomerName},\n\nThank you for contacting {CompanyName}. We have received your enquiry ({DocumentNo}) on {DocumentDate} and our team will respond shortly.\n{Signature}',
    defaultWhatsappBody: 'Thank you for contacting *{CompanyName}*! Your enquiry *{DocumentNo}* has been received. Our team will reach out shortly.',
  },
  {
    key: 'aging_collection',
    displayName: 'Overdue Collection Reminder',
    category: 'Collections & Statutory GST',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CustomerName}', '{DocumentNo}', '{DueDate}', '{BalanceAmount}', '{CompanyName}', '{Signature}'],
    defaultEmailSubject: 'Payment Reminder: {DocumentNo} — {CompanyName}',
    defaultEmailBody: 'Dear {CustomerName},\n\nThis is a gentle reminder that {BalanceAmount} against invoice {DocumentNo} (Due: {DueDate}) is currently overdue.\n\nKindly arrange payment at the earliest.\n{Signature}',
    defaultWhatsappBody: '*{CompanyName} — Payment Reminder*\nInvoice: *{DocumentNo}*\nDue Date: {DueDate}\nPending: *{BalanceAmount}*',
  },
  {
    key: 'auth_otp',
    displayName: 'Verification / OTP Email Code',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: false,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Recipient}', '{Timestamp}'],
    defaultEmailSubject: 'Your {CompanyName} verification code',
    defaultEmailBody: 'Your one-time verification code for {CompanyName} is ready. If you did not request this, contact your administrator.',
    defaultWhatsappBody: '',
  },
  {
    key: 'mfa_enrollment',
    displayName: 'Authenticator App Enrollment',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: false,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Recipient}', '{Timestamp}'],
    defaultEmailSubject: 'MFA Enrollment Instructions — {CompanyName}',
    defaultEmailBody: 'Multi-factor authentication has been initiated for your {CompanyName} account.',
    defaultWhatsappBody: '',
  },
  {
    key: 'security_lock_superadmin',
    displayName: 'Admin Lockout Escalation',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Timestamp}'],
    defaultEmailSubject: 'Security Alert: Account Locked — {CompanyName}',
    defaultEmailBody: 'An administrator account has been locked on {CompanyName} at {Timestamp}.',
    defaultWhatsappBody: '*{CompanyName} Security Alert*: Admin account locked at {Timestamp}.',
  },
  {
    key: 'security_lock_admin',
    displayName: 'Admin Lockout Advisory',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Timestamp}'],
    defaultEmailSubject: 'Account Locked Advisory — {CompanyName}',
    defaultEmailBody: 'Your account on {CompanyName} was locked at {Timestamp} due to repeated failed sign-in attempts.',
    defaultWhatsappBody: '*{CompanyName}*: Your account was locked at {Timestamp}.',
  },
  {
    key: 'security_unlock',
    displayName: 'Account Unlocked Confirmation',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Timestamp}'],
    defaultEmailSubject: 'Account Unlocked — {CompanyName}',
    defaultEmailBody: 'Your {CompanyName} account has been unlocked at {Timestamp}.',
    defaultWhatsappBody: '*{CompanyName}*: Your account has been unlocked.',
  },
  {
    key: 'security_recovery_reset',
    displayName: 'Access Reset Dispatch',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Timestamp}'],
    defaultEmailSubject: 'Access Reset — {CompanyName}',
    defaultEmailBody: 'An access recovery reset was issued for your {CompanyName} account at {Timestamp}.',
    defaultWhatsappBody: '*{CompanyName}*: Access reset issued at {Timestamp}.',
  },
  {
    key: 'briefing_dispatch',
    displayName: 'Executive Briefing Summary',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{DocumentDate}'],
    defaultEmailSubject: 'Executive Briefing — {CompanyName} ({DocumentDate})',
    defaultEmailBody: 'Daily Executive Briefing for {CompanyName} as of {DocumentDate}.',
    defaultWhatsappBody: '*{CompanyName} — Daily Briefing* ({DocumentDate})',
  },
  {
    key: 'storage_alert',
    displayName: 'Cloud Storage Health Warning',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Timestamp}'],
    defaultEmailSubject: 'Storage Alert — {CompanyName}',
    defaultEmailBody: 'Cloud storage threshold warning detected for {CompanyName} at {Timestamp}.',
    defaultWhatsappBody: '*{CompanyName} Storage Alert* at {Timestamp}.',
  },
  {
    key: 'scheduled_report',
    displayName: 'Scheduled Saved Report Email',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: false,
    adminOnly: true,
    tokens: ['{CompanyName}', '{DocumentDate}'],
    defaultEmailSubject: 'Scheduled Report — {CompanyName} ({DocumentDate})',
    defaultEmailBody: 'Please find attached your scheduled report from {CompanyName} generated on {DocumentDate}.',
    defaultWhatsappBody: '',
  },
  {
    key: 'smtp_test',
    displayName: 'SMTP Test Connection Email',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: false,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Recipient}', '{Timestamp}'],
    defaultEmailSubject: '{CompanyName} email test',
    defaultEmailBody: 'Outbound SMTP diagnostic test for {CompanyName} sent to {Recipient} at {Timestamp}.',
    defaultWhatsappBody: '',
  },
];

export function resolveTemplateSpec(key?: string): TemplateSpec {
  const found = TEMPLATE_CATALOG.find((t) => t.key === key);
  if (found) return found;
  const first = TEMPLATE_CATALOG[0];
  if (!first) throw new Error('TEMPLATE_CATALOG is empty');
  return first;
}

export function resolveTemplateKeyForEntity(entityType: string): string {
  switch (entityType.toUpperCase()) {
    case 'SALE': return 'sale';
    case 'QUOTATION': return 'quote';
    case 'PURCHASE': return 'purchase';
    case 'SALES_RETURN':
    case 'CREDIT_NOTE': return 'sales_return';
    case 'PURCHASE_RETURN':
    case 'DEBIT_NOTE': return 'purchase_return';
    case 'PAYMENT': return 'payment';
    case 'PURCHASE_REMITTANCE': return 'purchase_remittance';
    case 'ENQUIRY': return 'enquiry_client_ack';
    default: return 'sale';
  }
}

export function emailSubjectKey(tplKey: string): string {
  return `${EMAIL_TEMPLATE_PREFIX}${tplKey}.subject`;
}

export function emailBodyKey(tplKey: string): string {
  return `${EMAIL_TEMPLATE_PREFIX}${tplKey}.body`;
}

export function emailFormatKey(tplKey: string): string {
  return `${EMAIL_TEMPLATE_PREFIX}${tplKey}.format`;
}

export function emailSignatureKey(tplKey: string): string {
  return `${EMAIL_TEMPLATE_PREFIX}${tplKey}.attachSignature`;
}

export function whatsappBodyKey(tplKey: string): string {
  return `${WHATSAPP_TEMPLATE_PREFIX}${tplKey}.body`;
}

export function whatsappSignatureKey(tplKey: string): string {
  return `${WHATSAPP_TEMPLATE_PREFIX}${tplKey}.attachSignature`;
}

export function substituteTokens(template: string, tokens: Record<string, string>): string {
  let out = template;
  for (const [k, v] of Object.entries(tokens)) {
    const cleanKey = k.replace(/^\{+|\}+$/g, '');
    out = out.replaceAll(`{{${cleanKey}}}`, v).replaceAll(`{${cleanKey}}`, v);
  }
  return out;
}

export function resolveEmailTemplate(
  tplKey: string,
  getSetting: (key: string, fallback?: string) => string,
  tokens: Record<string, string>
): {
  subject: string;
  body: string;
  formatMode: 'HTML' | 'STANDARD';
  attachSignature: boolean;
  defaultCc: string;
  defaultBcc: string;
  senderEmail?: string;
  senderDisplayName?: string;
} {
  const spec = resolveTemplateSpec(tplKey);
  const globalFormat = getSetting(EMAIL_FORMAT_MODE_KEY, 'HTML').toUpperCase() === 'STANDARD' ? 'STANDARD' : 'HTML';
  const rawFormat = getSetting(emailFormatKey(tplKey), 'INHERIT').toUpperCase();
  const formatMode: 'HTML' | 'STANDARD' = rawFormat === 'HTML' || rawFormat === 'STANDARD' ? rawFormat : globalFormat;

  const globalSig = getSetting('email.signature.attachToEmail', 'true') !== 'false';
  const rawSig = getSetting(emailSignatureKey(tplKey), 'INHERIT').toUpperCase();
  const attachSignature = rawSig === 'ON' ? true : rawSig === 'OFF' ? false : globalSig;

  const signatureText = attachSignature ? getSetting('email.signature', `Regards,\n${tokens.CompanyName || ''}`) : '';
  const mergedTokens = { ...tokens, Signature: signatureText };

  const rawSubject = getSetting(emailSubjectKey(tplKey), '').trim() || spec.defaultEmailSubject;
  const rawBody = getSetting(emailBodyKey(tplKey), '').trim() || spec.defaultEmailBody;

  const DEPT_KEY_MAP: Record<string, string> = {
    SALES: 'sale',
    QUOTATION: 'quote',
    PURCHASE: 'purchase',
    RETURNS: 'return',
    ACCOUNTS: 'accounts',
  };
  const deptKey = DEPT_KEY_MAP[spec.department.toUpperCase()] ?? spec.department.toLowerCase();
  const routingOn = getSetting('email.activityRouting.enabled', 'false') === 'true';
  const deptEnabled = routingOn && (getSetting(`email.profile.${deptKey}.enabled`, 'false') === 'true' || Boolean(getSetting(`email.profile.${deptKey}.email`, '').trim()));
  const senderEmail = deptEnabled ? getSetting(`email.profile.${deptKey}.email`, '').trim() || undefined : undefined;
  const senderDisplayName = deptEnabled ? getSetting(`email.profile.${deptKey}.name`, '').trim() || undefined : undefined;

  return {
    subject: substituteTokens(rawSubject, mergedTokens),
    body: substituteTokens(rawBody, mergedTokens),
    formatMode,
    attachSignature,
    defaultCc: getSetting('email.default.cc', '').trim(),
    defaultBcc: getSetting('email.default.bcc', '').trim(),
    senderEmail,
    senderDisplayName,
  };
}

export function resolveWhatsappTemplate(
  tplKey: string,
  getSetting: (key: string, fallback?: string) => string,
  tokens: Record<string, string>
): { message: string; attachSignature: boolean } {
  const spec = resolveTemplateSpec(tplKey);
  const globalSig = getSetting('email.signature.attachToWhatsapp', 'false') === 'true';
  const rawSig = getSetting(whatsappSignatureKey(tplKey), 'INHERIT').toUpperCase();
  const attachSignature = rawSig === 'ON' ? true : rawSig === 'OFF' ? false : globalSig;
  const rawBody = getSetting(whatsappBodyKey(tplKey), '').trim() || spec.defaultWhatsappBody;
  const base = substituteTokens(rawBody, { ...tokens, Signature: '' }).trim();
  const sig = attachSignature ? getSetting('email.signature', tokens.CompanyName || '') : '';
  return {
    message: sig ? `${base}\n\n${sig}` : base,
    attachSignature,
  };
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function buildExecutiveEmailHtml(opts: {
  companyName: string;
  entityType: string;
  referenceNo: string;
  recipient: string;
  subject: string;
  body: string;
  formatMode: 'HTML' | 'STANDARD';
}): string {
  if (opts.formatMode === 'STANDARD') {
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.subject)}</title></head><body style="font-family:system-ui,sans-serif;padding:24px;white-space:pre-wrap;">${esc(opts.body)}</body></html>`;
  }
  const paragraphs = esc(opts.body).replace(/\n/g, '<br/>');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.subject)}</title><style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:Canvas;color:CanvasText;}.card{max-width:680px;margin:0 auto;border:1px solid ButtonBorder;border-radius:12px;overflow:hidden;}.hero{padding:18px 24px;border-bottom:2px solid ButtonBorder;display:flex;justify-content:space-between;align-items:center;}.badge{font-size:11px;font-weight:700;padding:4px 10px;border:1px solid ButtonBorder;border-radius:999px;}.content{padding:24px;line-height:1.6;font-size:14px;}.footer{padding:14px 24px;border-top:1px solid ButtonBorder;font-size:11px;opacity:.75;}</style></head><body><div class="card"><div class="hero"><div><div style="font-size:17px;font-weight:800;">${esc(opts.companyName)}</div><div style="font-size:12px;opacity:.75;">To: ${esc(opts.recipient)}</div></div><span class="badge">${esc(opts.entityType)} • ${esc(opts.referenceNo)}</span></div><div class="content"><div style="font-weight:700;margin-bottom:12px;font-size:15px;">${esc(opts.subject)}</div><div>${paragraphs}</div></div><div class="footer">Dispatched by ${esc(opts.companyName)} Enterprise ERP</div></div></body></html>`;
}
