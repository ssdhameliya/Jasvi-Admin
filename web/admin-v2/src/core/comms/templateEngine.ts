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
  {
    key: 'gst_rule36_notice',
    displayName: 'GST Rule 36(4) Discrepancy Notice',
    category: 'Collections & Statutory GST',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{SupplierName}', '{SupplierGstin}', '{InvoiceNo}', '{InvoiceDate}', '{TaxableAmount}', '{TaxAmount}', '{GstBreakup}', '{RegisterStatus}', '{CompanyName}', '{CompanyGstin}'],
    defaultEmailSubject: 'Urgent: GST Rule 36(4) Notice for Invoice {InvoiceNo}',
    defaultEmailBody: 'Dear {SupplierName},\n\nSub: Discrepancy Notice under CGST Rule 36(4) / Section 16(2)(aa) for Invoice #{InvoiceNo}\n\nPurchase Bill #{InvoiceNo} dated {InvoiceDate} (Taxable {TaxableAmount}, GST {TaxAmount} — {GstBreakup}) is not reflected in our GSTR-2B return ({RegisterStatus}).\n\nKindly upload/amend this invoice in your GSTR-1 return immediately.\n\nBuyer: {CompanyName} ({CompanyGstin})',
    defaultWhatsappBody: 'Dear *{SupplierName}*,\n\n*GST Rule 36(4) Notice for Invoice #{InvoiceNo}*\nDated: {InvoiceDate} • Taxable: {TaxableAmount} • GST: {TaxAmount}\nNot reflected in our GSTR-2B. Kindly upload in GSTR-1.\n\n• {CompanyName} ({CompanyGstin})',
  },
  {
    key: 'bank_unreconciled_digest',
    displayName: 'Unreconciled Bank Statement Digest',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Environment}', '{OpenCount}', '{UnreconciledCredits}', '{UnreconciledDebits}', '{OldestDate}', '{BankAccountCount}', '{SummaryLines}'],
    defaultEmailSubject: 'Bank Reconciliation Digest ({Environment}) - {OpenCount} Open Transaction(s) | {CompanyName}',
    defaultEmailBody: 'Automated Bank Reconciliation Digest for {CompanyName} ({Environment}):\n\n• Open Unmatched Lines: {OpenCount}\n• Unreconciled Credits: {UnreconciledCredits}\n• Unreconciled Debits: {UnreconciledDebits}\n• Oldest Open Date: {OldestDate}\n• Accounts Affected: {BankAccountCount}\n\n{SummaryLines}',
    defaultWhatsappBody: '*BANK RECONCILIATION DIGEST ({Environment})*\nCompany: {CompanyName}\nOpen: {OpenCount} (Since {OldestDate})\nCredits: {UnreconciledCredits} • Debits: {UnreconciledDebits}\n\n{SummaryLines}',
  },
  {
    key: 'enquiry_admin_alert',
    displayName: 'Website Enquiry / Feedback Admin Alert',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'QUOTATION',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{EnquiryNo}', '{EnquiryType}', '{ClientName}', '{ClientCompany}', '{Phone}', '{Email}', '{Location}', '{ProductSeries}', '{TechSpecs}', '{Rating}', '{Message}', '{SourcePage}'],
    defaultEmailSubject: '{EnquiryType} {EnquiryNo} • {ClientName} | {CompanyName}',
    defaultEmailBody: 'New {EnquiryType} via {SourcePage}:\n\n• Ref: {EnquiryNo}\n• Client: {ClientName} ({ClientCompany})\n• Phone: {Phone} | Email: {Email}\n• Location: {Location}\n• Product: {ProductSeries}\n• Specs: {TechSpecs}\n• Rating: {Rating}\n\n{Message}',
    defaultWhatsappBody: '*{EnquiryType}: {EnquiryNo}*\nClient: {ClientName} ({ClientCompany})\nPhone: {Phone}\nProduct: {ProductSeries}\nDetails: {Message}',
  },
  {
    key: 'feedback_client_ack',
    displayName: 'Website Feedback Visitor Acknowledgement',
    category: 'Scheduled Reports, Briefings & System (Admin)',
    department: 'QUOTATION',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{ClientName}', '{EnquiryNo}', '{FeedbackNo}', '{Rating}', '{Message}', '{CompanyContactLine}', '{Signature}'],
    defaultEmailSubject: 'Thank you for your feedback • {CompanyName} (Ref {EnquiryNo})',
    defaultEmailBody: 'Dear {ClientName},\n\nThank you for sharing your valuable feedback with {CompanyName}!\n\n• Feedback Reference: {EnquiryNo}\n• Rating: {Rating}\n• Summary: {Message}\n\n{CompanyContactLine}\n\n{Signature}',
    defaultWhatsappBody: 'Dear {ClientName},\nThank you for sharing your feedback with *{CompanyName}*!\nRef: *{EnquiryNo}* • Rating: *{Rating}*\n{Message}',
  },
  {
    key: 'rogue_alert',
    displayName: 'Unlicensed Instance Security Alert',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{ClientIp}', '{Users}', '{ClientVersion}', '{KickUrl}', '{SupportBrand}'],
    defaultEmailSubject: 'Security Alert: Unlicensed Local Instance Detected - {CompanyName}',
    defaultEmailBody: 'An unlicensed workstation connected to {SupportBrand}:\n\n• Company: {CompanyName}\n• Machine ID: {MachineId}\n• IP: {ClientIp}\n• Users: {Users}\n• Version: {ClientVersion}\n\nKick & Block: {KickUrl}',
    defaultWhatsappBody: '*SECURITY ALERT: UNLICENSED INSTANCE*\nCompany: {CompanyName}\nMachine: {MachineId} • IP: {ClientIp}\nKick: {KickUrl}',
  },
  {
    key: 'license_activation',
    displayName: 'Enterprise License Activation Delivery',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Tier}', '{MachineId}', '{ValidUntil}', '{JlicFilename}', '{JsonFilename}', '{IssuerBrand}', '{SupportEmail}'],
    defaultEmailSubject: 'Official {IssuerBrand} Enterprise License Activation - {CompanyName}',
    defaultEmailBody: 'Dear {CompanyName},\n\nYour {IssuerBrand} license ({Tier}) for {MachineId} is active until {ValidUntil}.\nAttached: {JlicFilename}, {JsonFilename}.\n\nSupport: {SupportEmail}',
    defaultWhatsappBody: 'Your *{IssuerBrand}* License is ACTIVE!\nCompany: {CompanyName}\nTier: {Tier} • Valid Until: {ValidUntil}',
  },
  {
    key: 'subscription_expiry_warning',
    displayName: 'Company Subscription Expiry Reminder',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Tier}', '{MachineId}', '{ValidUntil}', '{DaysRemaining}', '{ReminderStage}', '{RenewalFee}', '{SupportEmail}', '{SupportPhone}', '{IssuerBrand}'],
    defaultEmailSubject: 'Subscription Notice ({ReminderStage}): {IssuerBrand} {Tier} Plan for {CompanyName}',
    defaultEmailBody: 'Dear {CompanyName},\n\nYour {IssuerBrand} {Tier} plan ({MachineId}) expires on {ValidUntil} ({DaysRemaining} days left).\nAnnual Renewal Fee: {RenewalFee}\n\nSupport: {SupportEmail} | {SupportPhone}',
    defaultWhatsappBody: '*SUBSCRIPTION NOTICE ({ReminderStage})*\nCompany: {CompanyName}\nValid Until: {ValidUntil} ({DaysRemaining} days left)\nFee: {RenewalFee}',
  },
  {
    key: 'subscription_renewal_receipt',
    displayName: 'Subscription Renewal Confirmation',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{Tier}', '{MachineId}', '{ValidUntil}', '{RenewalDays}', '{AmountPaid}', '{UtrReference}', '{IssuerBrand}', '{SupportEmail}'],
    defaultEmailSubject: 'Subscription Renewed: {CompanyName} Extended Until {ValidUntil} | {IssuerBrand}',
    defaultEmailBody: 'Dear {CompanyName},\n\nYour {IssuerBrand} {Tier} subscription has been extended by +{RenewalDays} days until {ValidUntil}.\nPayment: {AmountPaid} (Ref: {UtrReference})\n\nSupport: {SupportEmail}',
    defaultWhatsappBody: '*SUBSCRIPTION RENEWED*\nCompany: {CompanyName}\nExtended: +{RenewalDays} days • Valid Until: {ValidUntil}\nRef: {AmountPaid} • {UtrReference}',
  },
  {
    key: 'superadmin_purchase_request',
    displayName: 'License Purchase & Upgrade Request Alert',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{RequestType}', '{CurrentTier}', '{RequestedTier}', '{RequestedDays}', '{ContactPerson}', '{Phone}', '{Email}', '{AmountPaid}', '{UtrReference}', '{IssuerBrand}'],
    defaultEmailSubject: 'License Request ({RequestType}): {CompanyName} -> {RequestedTier}',
    defaultEmailBody: 'Client {CompanyName} ({MachineId}) requested {RequestType}: {CurrentTier} -> {RequestedTier} ({RequestedDays} days).\nContact: {ContactPerson} ({Phone}, {Email})\nAmount: {AmountPaid} | UTR: {UtrReference}',
    defaultWhatsappBody: '*{IssuerBrand}* License Request ({RequestType})\n{CompanyName}: {CurrentTier} -> {RequestedTier}\nAmount: {AmountPaid} • UTR: {UtrReference}',
  },
  {
    key: 'license_client_request_submitted',
    displayName: 'Client License Request & UTR Receipt',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{LeadId}', '{RequestType}', '{RequestedTier}', '{RequestedDays}', '{AmountPaid}', '{UtrReference}', '{SubmittedAt}', '{IssuerBrand}', '{SupportEmail}'],
    defaultEmailSubject: '[{IssuerBrand}] License Request Received (#{LeadId}) — {CompanyName}',
    defaultEmailBody: 'Dear {CompanyName} Team,\n\nWe received your license request (#{LeadId}) for {RequestedTier} ({RequestedDays} days).\nDeclared Amount: {AmountPaid} | UTR: {UtrReference}\nSubmitted At: {SubmittedAt}\n\nSupport: {SupportEmail}',
    defaultWhatsappBody: '*{IssuerBrand}* License Request (#{LeadId})\nPlan: {RequestedTier} ({RequestedDays} days)\nUTR: {UtrReference} — under review.',
  },
  {
    key: 'license_client_rejected',
    displayName: 'Client License Request Decision Notice',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{LeadId}', '{RequestedTier}', '{UtrReference}', '{RejectionReason}', '{ReviewedBy}', '{ReviewedAt}', '{IssuerBrand}', '{SupportEmail}'],
    defaultEmailSubject: '[{IssuerBrand}] Update on License Request (#{LeadId}) — {CompanyName}',
    defaultEmailBody: 'Dear {CompanyName} Team,\n\nLicense request (#{LeadId}) for {RequestedTier} could not be approved.\nReason: {RejectionReason}\nReviewed By: {ReviewedBy} at {ReviewedAt}\n\nSupport: {SupportEmail}',
    defaultWhatsappBody: '*{IssuerBrand}* License Request (#{LeadId}) Not Approved\nRemarks: {RejectionReason}\nSupport: {SupportEmail}',
  },
  {
    key: 'superadmin_lead_action_confirmation',
    displayName: 'Super Admin License Action Confirmation',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{LeadId}', '{Decision}', '{RequestedTier}', '{ValidUntil}', '{UtrReference}', '{RejectionReason}', '{ClientDispatchSummary}', '{ReviewedBy}', '{ReviewedAt}', '{IssuerBrand}'],
    defaultEmailSubject: '[{IssuerBrand}] Action Confirmed: Lead #{LeadId} {Decision} — {CompanyName}',
    defaultEmailBody: 'Super Admin action confirmed:\n\n• Lead #{LeadId}: {Decision}\n• Company: {CompanyName} ({MachineId})\n• Plan: {RequestedTier} until {ValidUntil}\n• UTR: {UtrReference}\n• Remarks: {RejectionReason}\n• Dispatch: {ClientDispatchSummary}\n• By: {ReviewedBy} at {ReviewedAt}',
    defaultWhatsappBody: '*{IssuerBrand}* Lead #{LeadId} {Decision}\nCompany: {CompanyName}\nDispatch: {ClientDispatchSummary}',
  },
  {
    key: 'superadmin_admin_bootstrap',
    displayName: 'New Workstation Admin Bootstrap Alert',
    category: 'Platform Licensing & Security Alerts (Super Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: false,
    adminOnly: true,
    tokens: ['{CompanyName}', '{MachineId}', '{AdminName}', '{Username}', '{AdminEmail}', '{Phone}', '{CompanyGstin}', '{IssuerBrand}'],
    defaultEmailSubject: 'New Workstation Admin Created: {CompanyName} ({MachineId})',
    defaultEmailBody: 'A licensed workstation completed Administrator onboarding in {IssuerBrand}:\n\n• Company: {CompanyName} ({CompanyGstin})\n• Machine ID: {MachineId}\n• Primary Admin: {AdminName} ({Username})\n• Email: {AdminEmail} | Phone: {Phone}',
    defaultWhatsappBody: '',
  },
  {
    key: 'registration_user_submitted',
    displayName: 'User Registration Submission Receipt',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: false,
    tokens: ['{CompanyName}', '{FullName}', '{Username}', '{RequestedRole}', '{SubmittedAt}', '{Signature}'],
    defaultEmailSubject: '[{CompanyName}] Registration Submitted — Awaiting Admin Approval ({Username})',
    defaultEmailBody: 'Dear {FullName},\n\nYour registration request ({Username} • {RequestedRole}) was submitted at {SubmittedAt} and is awaiting Administrator approval.\n\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}* — Registration Submitted\n{FullName} ({Username} • {RequestedRole}) is awaiting Administrator approval.',
  },
  {
    key: 'registration_admin_action_confirmation',
    displayName: 'Company Admin Registration Action Confirmation',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{FullName}', '{Username}', '{Decision}', '{AssignedRole}', '{RejectionReason}', '{ReviewedBy}', '{ReviewedAt}', '{Channel}', '{Signature}'],
    defaultEmailSubject: '[{CompanyName}] Action Confirmed: {FullName} ({Username}) {Decision}',
    defaultEmailBody: 'Registration decision processed:\n\n• Applicant: {FullName} ({Username})\n• Decision: {Decision}\n• Role: {AssignedRole}\n• Remarks: {RejectionReason}\n• Via: {Channel} by {ReviewedBy} at {ReviewedAt}\n\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}* Registration Action\n{FullName} ({Username}): *{Decision}* • Role: {AssignedRole}',
  },
  {
    key: 'registration_admin_approval_request',
    displayName: 'New User Registration Approval (Online Link)',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{FullName}', '{Username}', '{Email}', '{Phone}', '{RequestedRole}', '{ReviewUrl}', '{SubmittedAt}', '{Signature}'],
    defaultEmailSubject: '[{CompanyName}] Action Required: Approve New User {FullName} ({Username})',
    defaultEmailBody: 'Dear Administrator,\n\n{FullName} ({Username}, {Email}, {Phone}) requested {RequestedRole} at {SubmittedAt}.\nReview link (expires 72h): {ReviewUrl}\n\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}* — Approve New User\n{FullName} ({Username}) • {RequestedRole}\nLink: {ReviewUrl}',
  },
  {
    key: 'registration_user_approved',
    displayName: 'User Account Approved Confirmation',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{FullName}', '{Username}', '{AssignedRole}', '{MfaRequirement}', '{ReviewedBy}', '{ReviewedAt}', '{Signature}'],
    defaultEmailSubject: '[{CompanyName}] Your ERP Account Is Approved ({Username})',
    defaultEmailBody: 'Dear {FullName},\n\nYour ERP account ({Username}) has been approved!\nRole: {AssignedRole}\nMFA Policy: {MfaRequirement}\nApproved By: {ReviewedBy} at {ReviewedAt}\n\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}* — Account Approved\n{FullName} ({Username}) • Role: {AssignedRole}\nYou can now sign in.',
  },
  {
    key: 'registration_user_rejected',
    displayName: 'User Registration Decision Notice',
    category: 'Authentication, Lockout & Recovery (Admin)',
    department: 'ACCOUNTS',
    supportsEmail: true,
    supportsWhatsapp: true,
    adminOnly: true,
    tokens: ['{CompanyName}', '{FullName}', '{Username}', '{RequestedRole}', '{RejectionReason}', '{ReviewedBy}', '{ReviewedAt}', '{Signature}'],
    defaultEmailSubject: '[{CompanyName}] Update on Your ERP Account Request ({Username})',
    defaultEmailBody: 'Dear {FullName},\n\nYour registration request ({Username} • {RequestedRole}) was not approved.\nRemarks: {RejectionReason}\nReviewed By: {ReviewedBy} at {ReviewedAt}\n\n{Signature}',
    defaultWhatsappBody: '*{CompanyName}* — Account Request Not Approved\n{FullName} ({Username})\nRemarks: {RejectionReason}',
  },
];

export function buildSampleTokens(companyName: string, formattedDate: string, signature?: string): Record<string, string> {
  const safeCompany = companyName?.trim() || 'Sample Enterprise Ltd';
  const safeDate = formattedDate?.trim() || '26 Nov 2026';
  const sig = signature?.trim() || `Regards,\n${safeCompany}`;
  return {
    CustomerName: 'Shree Hari Traders',
    PartyName: 'Shree Hari Traders',
    SupplierName: 'Apex Precision Components',
    DocumentNo: 'INV/26-11-2026/0042',
    DocumentDate: safeDate,
    TotalAmount: '₹ 1,25,000.00',
    SubtotalAmount: '₹ 1,05,932.20',
    TaxAmount: '₹ 19,067.80',
    PaidAmount: '₹ 75,000.00',
    BalanceAmount: '₹ 50,000.00',
    DueDate: safeDate,
    ValidUntil: safeDate,
    PartyGstin: '24AADCS0472N1Z1',
    OriginalDocument: 'INV/26-11-2026/0042',
    ReturnReason: 'Quality specification mismatch on 2 units',
    PaymentMode: 'NEFT / RTGS',
    PaymentReference: 'UTR20261126009182',
    ReferenceNo: 'UTR20261126009182',
    PaymentDate: safeDate,
    Narration: 'Partial settlement against running invoice',
    CompanyName: safeCompany,
    AppName: `${safeCompany} ERP`,
    CompanyGstin: '24ABCDE1234F1Z5',
    Signature: sig,
    AsOfDate: safeDate,
    TotalOutstanding: '₹ 1,85,400.00',
    OverdueAmount: '₹ 64,200.00',
    OpenInvoiceCount: '4',
    OverdueBucketSummary: '0-30d: ₹ 1,21,200 | 31-60d: ₹ 42,000 | 61-90d: ₹ 22,200',
    UrgencySubjectPrefix: 'Payment Reminder & Outstanding Statement',
    UrgencyIntro: `This is a polite reminder regarding your overdue balance with ${safeCompany}.`,
    PaymentDetails: 'Bank: State Bank of India | A/C: XXXX4819 | IFSC: SBIN0001234',
    BankName: 'State Bank of India',
    BankAccount: 'XXXX4819',
    Ifsc: 'SBIN0001234',
    UpiId: 'accounts@example.upi',
    SupplierGstin: '24AAACW1234K1Z2',
    InvoiceNo: 'PUR-2026-881',
    InvoiceDate: safeDate,
    TaxableAmount: '₹ 50,000.00',
    GstBreakup: 'CGST 9% + SGST 9%',
    RegisterStatus: 'Present in Purchase Register • Missing in GSTR-2B',
    Purpose: 'password reset',
    OtpCode: '482910',
    ExpiryMinutes: '10',
    Username: 'officeadmin',
    AdminName: 'Office Administrator',
    FullName: 'Aarav Mehta',
    AdminEmail: 'admin@example.com',
    AdminPhone: '+91 9876543210',
    TicketId: 'SEC-482190',
    Timestamp: `${safeDate} 10:15 AM IST`,
    Environment: 'UAT',
    Recipient: 'admin@example.com',
    EnquiryNo: 'ENQ/28-11-2026/0001',
    FeedbackNo: 'FBK/28-11-2026/0001',
    ClientName: 'Ramesh Patel',
    ClientCompany: 'Apex Flow Systems',
    ProductSeries: 'Globe Valves',
    Rating: '5 / 5',
    Message: 'Please quote Class 300 CF8M Globe Valves.',
    CompanyContactLine: `${safeCompany} • +91 9800000000 • sales@example.com`,
    Tier: 'ENTERPRISE',
    MachineId: 'WIN-77A1-99C4',
    DaysRemaining: '15',
    ReminderStage: '15 Days Left',
    RenewalFee: '₹ 3,500.00 + GST',
    RenewalDays: '365',
    AmountPaid: '₹ 4,130.00',
    UtrReference: 'UTR2026112700192',
    LeadId: '104',
    Decision: 'APPROVED',
    RequestedTier: 'GOLD',
    CurrentTier: 'SILVER',
    RequestedRole: 'SALES',
    AssignedRole: 'SALES',
    OpenCount: '12',
    UnreconciledCredits: '₹ 1,45,000.00',
    UnreconciledDebits: '₹ 42,800.00',
    OldestDate: safeDate,
    BankAccountCount: '2',
    SummaryLines: '• HDFC Bank (XXXX1234): 8 open lines',
    IssuerBrand: `${safeCompany} ERP`,
    SupportEmail: 'support@example.com',
    SupportPhone: '+91 9000011111',
  };
}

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

export interface SenderProfileOption {
  id: string;
  label: string;
  email: string;
  displayName: string;
}

export function resolveEntitySenderProfiles(
  getSetting: (key: string, fallback?: string) => string,
  companyName: string
): SenderProfileOption[] {
  const out: SenderProfileOption[] = [];
  const masterEmail = getSetting('email.smtp.from', getSetting('email.username', '')).trim();
  if (masterEmail) {
    out.push({ id: 'master', label: `Company Master (${masterEmail})`, email: masterEmail, displayName: companyName });
  }
  const routingOn = getSetting('email.activityRouting.enabled', 'false') === 'true';
  if (!routingOn) return out;
  for (const [k, label] of [
    ['sale', 'Sales Dept'],
    ['quote', 'Quotation Dept'],
    ['purchase', 'Purchase Dept'],
    ['return', 'Returns Dept'],
    ['accounts', 'Accounts Dept'],
  ] as const) {
    const email = getSetting(`email.profile.${k}.email`, '').trim();
    const enabled = getSetting(`email.profile.${k}.enabled`, 'false') === 'true' || Boolean(email);
    if (enabled && email && !out.some((o) => o.email.toLowerCase() === email.toLowerCase())) {
      const displayName = getSetting(`email.profile.${k}.name`, '').trim() || `${companyName} — ${label}`;
      out.push({ id: k, label: `${label} (${email})`, email, displayName });
    }
  }
  return out;
}

export function buildExecutiveEmailHtml(opts: {
  companyName: string;
  tagline?: string;
  entityType: string;
  referenceNo: string;
  recipient: string;
  subject: string;
  body: string;
  formatMode: 'HTML' | 'STANDARD';
  documentDate?: string;
  totalAmount?: string;
  paidAmount?: string;
  balanceAmount?: string;
  statusBadge?: string;
  publicStatusUrl?: string;
  signatureDataUrl?: string;
}): string {
  if (opts.formatMode === 'STANDARD') {
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.subject)}</title></head><body style="font-family:system-ui,sans-serif;padding:24px;white-space:pre-wrap;">${esc(opts.body)}</body></html>`;
  }
  const paragraphs = esc(opts.body).replace(/\n/g, '<br/>');
  const kpiCells: string[] = [];
  if (opts.documentDate) kpiCells.push(`<div><div style="font-size:10px;opacity:.65;text-transform:uppercase;">Date</div><strong>${esc(opts.documentDate)}</strong></div>`);
  if (opts.totalAmount) kpiCells.push(`<div><div style="font-size:10px;opacity:.65;text-transform:uppercase;">Total Value</div><strong>${esc(opts.totalAmount)}</strong></div>`);
  if (opts.paidAmount) kpiCells.push(`<div><div style="font-size:10px;opacity:.65;text-transform:uppercase;">Paid</div><strong>${esc(opts.paidAmount)}</strong></div>`);
  if (opts.balanceAmount) kpiCells.push(`<div><div style="font-size:10px;opacity:.65;text-transform:uppercase;">Balance</div><strong>${esc(opts.balanceAmount)}</strong></div>`);
  if (opts.statusBadge) kpiCells.push(`<div><div style="font-size:10px;opacity:.65;text-transform:uppercase;">Status</div><strong>${esc(opts.statusBadge)}</strong></div>`);
  const kpiBlock = kpiCells.length > 0
    ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;padding:14px 24px;border-bottom:1px solid ButtonBorder;font-size:12px;">${kpiCells.join('')}</div>`
    : '';
  const ctaBlock = opts.publicStatusUrl
    ? `<div style="margin-top:18px;"><a href="${esc(opts.publicStatusUrl)}" style="display:inline-block;padding:10px 18px;border-radius:8px;border:1px solid ButtonBorder;text-decoration:none;font-weight:700;font-size:12px;color:CanvasText;">View Live Payment &amp; Document Status</a></div>`
    : '';
  const sigBlock = opts.signatureDataUrl
    ? `<div style="margin-top:18px;padding-top:12px;border-top:1px dashed ButtonBorder;"><img src="${esc(opts.signatureDataUrl)}" alt="Authorized Signature" style="max-height:54px;max-width:180px;object-fit:contain;" /></div>`
    : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.subject)}</title><style>body{font-family:system-ui,-apple-system,sans-serif;margin:0;padding:24px;background:Canvas;color:CanvasText;}.card{max-width:680px;margin:0 auto;border:1px solid ButtonBorder;border-radius:12px;overflow:hidden;}.hero{padding:18px 24px;border-bottom:2px solid ButtonBorder;display:flex;justify-content:space-between;align-items:center;gap:12px;}.badge{font-size:11px;font-weight:700;padding:4px 10px;border:1px solid ButtonBorder;border-radius:999px;white-space:nowrap;}.content{padding:24px;line-height:1.6;font-size:14px;}.footer{padding:14px 24px;border-top:1px solid ButtonBorder;font-size:11px;opacity:.75;}</style></head><body><div class="card"><div class="hero"><div><div style="font-size:17px;font-weight:800;">${esc(opts.companyName)}</div>${opts.tagline ? `<div style="font-size:11px;opacity:.7;">${esc(opts.tagline)}</div>` : ''}<div style="font-size:12px;opacity:.75;">To: ${esc(opts.recipient)}</div></div><span class="badge">${esc(opts.entityType)} • ${esc(opts.referenceNo)}</span></div>${kpiBlock}<div class="content"><div style="font-weight:700;margin-bottom:12px;font-size:15px;">${esc(opts.subject)}</div><div>${paragraphs}</div>${ctaBlock}${sigBlock}</div><div class="footer">Dispatched by ${esc(opts.companyName)} Enterprise ERP</div></div></body></html>`;
}
