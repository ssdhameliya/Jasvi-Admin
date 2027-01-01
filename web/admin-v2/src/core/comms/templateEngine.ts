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

export interface EmailLineItemPreview {
  description: string;
  hsnSac?: string;
  quantity?: string;
  gst?: string;
  total?: string;
}

export interface CompanyEmailBranding {
  companyName: string;
  tagline?: string;
  primaryColor?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  bankHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  upiId?: string;
}

export function buildCompanyEmailBranding(
  getSetting: (key: string, fallback?: string) => string,
  fallbackCompanyName: string
): CompanyEmailBranding {
  const companyName = getSetting('company.name', fallbackCompanyName).trim() || fallbackCompanyName;
  const rawTagline = getSetting('company.tagline', '').trim();
  const tagline = !rawTagline || rawTagline.toLowerCase() === 'business management suite'
    ? 'OFFICIAL PAYMENT & SETTLEMENT RECORD'
    : rawTagline;
  const rawColor = getSetting('branding.primaryColor', '#1e3a8a').trim();
  const primaryColor = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : '#1e3a8a';
  return {
    companyName,
    tagline,
    primaryColor,
    phone: getSetting('company.phone', '').trim(),
    email: getSetting('company.email', '').trim(),
    website: getSetting('company.website', '').trim(),
    address: getSetting('company.address', '').trim(),
    bankHolder: getSetting('payment.accountHolder', companyName).trim() || companyName,
    bankName: getSetting('payment.bankName', getSetting('company.bank.name', '')).trim(),
    accountNumber: getSetting('payment.accountNumber', getSetting('company.bank.account', '')).trim(),
    ifsc: getSetting('payment.ifsc', getSetting('company.bank.ifsc', '')).trim(),
    upiId: getSetting('payment.upiId', getSetting('company.upiId', '')).trim(),
  };
}

function safeHex(raw: string | undefined, fallback: string): string {
  const clean = (raw ?? '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : fallback;
}

function safeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  const t = raw.trim().toLowerCase();
  return t.startsWith('http://') || t.startsWith('https://');
}

function parseMoney(raw?: string): number {
  if (!raw) return 0;
  const num = Number(String(raw).replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? num : 0;
}

function firstNonEmpty(...candidates: (string | undefined)[]): string {
  for (const c of candidates) {
    if (c && c.trim()) return c.trim();
  }
  return '';
}

function kvRowHtml(label: string, value: string, monospace = false, badgeFg?: string, badgeBg?: string, withBorder = true): string {
  const border = withBorder ? 'border-bottom:1px solid #f1f5f9;' : '';
  let cell = `<strong>${esc(value)}</strong>`;
  if (badgeFg || badgeBg) {
    const fg = safeHex(badgeFg, '#1e293b');
    const bg = safeHex(badgeBg, '#f1f5f9');
    cell = `<span style="display:inline-block;background-color:${bg};color:${fg};border:1px solid #cbd5e1;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700;${monospace ? 'font-family:ui-monospace,Consolas,monospace;' : ''}">${esc(value)}</span>`;
  } else if (monospace) {
    cell = `<span style="font-family:ui-monospace,Consolas,monospace;font-weight:700;background-color:#f1f5f9;border:1px solid #cbd5e1;padding:2px 8px;border-radius:4px;font-size:12px;color:#334155;">${esc(value)}</span>`;
  }
  return `<tr><td style="padding:8px 14px;width:38%;font-size:12px;font-weight:600;color:#64748b;${border}">${esc(label)}</td><td style="padding:8px 14px;font-size:13px;color:#0f172a;word-break:break-word;${border}">${cell}</td></tr>`;
}

function kvSectionHtml(title: string, accentHex: string, rows: { label: string; value: string; mono?: boolean; fg?: string; bg?: string }[]): string {
  if (rows.length === 0) return '';
  const body = rows.map((r, i) => kvRowHtml(r.label, r.value, Boolean(r.mono), r.fg, r.bg, i + 1 < rows.length)).join('');
  return `<div style="margin:16px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background-color:#ffffff;"><div style="background-color:#f1f5f9;padding:9px 14px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:${safeHex(accentHex, '#1e3a8a')};text-transform:uppercase;letter-spacing:0.5px;">${esc(title)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;">${body}</table></div>`;
}

function kpiGridHtml(title: string, tiles: { label: string; value: string; note: string; color: string }[]): string {
  if (tiles.length === 0) return '';
  const pct = Math.floor(100 / tiles.length);
  const cells = tiles.map((t) => `<td width="${pct}%" style="width:${pct}%;vertical-align:top;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:11px 13px;"><div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.4px;">${esc(t.label)}</div><div style="font-size:16px;font-weight:700;color:${safeHex(t.color, '#0f172a')};margin-top:4px;word-break:break-word;">${esc(t.value)}</div><div style="font-size:11px;color:#475569;margin-top:3px;">${esc(t.note)}</div></td>`).join('');
  return `<div style="margin:16px 0;"><div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">${esc(title)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="6" border="0" style="width:100%;border-collapse:separate;border-spacing:6px;margin:-6px;"><tr>${cells}</tr></table></div>`;
}

/**
 * 1:1 Web port of Jasvi-Desktop TokenTemplateEngine.wrapInRichCardHtml +
 * MessageTemplateService.formatExecutiveHtmlEmail (Outlook/Gmail/mobile-safe table HTML).
 */
export function buildExecutiveEmailHtml(opts: {
  companyName: string;
  tagline?: string;
  primaryColor?: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  entityType: string;
  referenceNo: string;
  recipient: string;
  partyName?: string;
  partyGstin?: string;
  dueDate?: string;
  originalDocumentNo?: string;
  subtotalAmount?: string;
  taxAmount?: string;
  taxBreakup?: string;
  paymentMode?: string;
  paymentReference?: string;
  hasDualBank?: boolean;
  bankHolder?: string;
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  upiId?: string;
  lineItems?: EmailLineItemPreview[];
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
    return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(opts.subject)}</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;padding:24px;white-space:pre-wrap;color:#1e293b;">${esc(opts.body)}</body></html>`;
  }

  const primary = safeHex(opts.primaryColor, '#1e3a8a');
  const company = firstNonEmpty(opts.companyName, 'JASVI ERP');
  const tagline = firstNonEmpty(opts.tagline, 'OFFICIAL PAYMENT & SETTLEMENT RECORD').toUpperCase();
  const docLabel = firstNonEmpty(opts.entityType, 'COMMERCIAL DOCUMENT').replace(/_/g, ' ').toUpperCase();
  const docNo = firstNonEmpty(opts.referenceNo, '-');
  const resolvedParty = firstNonEmpty(opts.partyName, opts.recipient, 'Valued Client');
  const resolvedDate = firstNonEmpty(opts.documentDate, '-');
  const badgeText = firstNonEmpty(opts.statusBadge, 'OFFICIAL').toUpperCase();

  let badgeBg = primary;
  if ((badgeText.includes('PAID') && !badgeText.includes('PARTIAL') && !badgeText.includes('UNPAID')) || badgeText.includes('SETTLED') || badgeText.includes('APPROVED') || badgeText.includes('ACCEPTED') || badgeText.includes('RECEIVED')) {
    badgeBg = '#16a34a';
  } else if (badgeText.includes('PARTIAL') || badgeText.includes('PENDING') || badgeText.includes('SENT')) {
    badgeBg = '#d97706';
  } else if (badgeText.includes('OVERDUE') || badgeText.includes('CANCEL') || badgeText.includes('REJECT')) {
    badgeBg = '#dc2626';
  }

  const isQuotation = docLabel.includes('QUOT');
  const isPurchase = docLabel.includes('PURCHASE') || docLabel.includes('REMITTANCE');
  const isReturn = docLabel.includes('RETURN') || docLabel.includes('CREDIT NOTE') || docLabel.includes('DEBIT NOTE') || docLabel.includes('REFUND');
  const isSettlement = docLabel.includes('RECEIPT') || docLabel.includes('REMITTANCE') || docLabel.includes('REFUND');
  const isSalesInvoice = !isQuotation && !isPurchase && !isReturn && (docLabel.includes('INVOICE') || docLabel.includes('SALE'));

  const totalNum = parseMoney(opts.totalAmount ?? opts.paidAmount);
  const balanceNum = parseMoney(opts.balanceAmount);
  const paidNum = parseMoney(opts.paidAmount);
  const zeroBal = balanceNum <= 0.009;
  const balColor = zeroBal ? '#16a34a' : '#dc2626';
  const totalStr = firstNonEmpty(opts.totalAmount, opts.paidAmount, '-');
  const paidStr = firstNonEmpty(opts.paidAmount, zeroBal ? totalStr : '₹0.00');
  const balanceStr = firstNonEmpty(opts.balanceAmount, '₹0.00');

  // 1. 4-Column Metadata Strip
  const partyLabel = isPurchase ? 'SUPPLIER' : isQuotation ? 'QUOTED FOR' : isSettlement ? 'PARTY' : 'BILLED TO';
  const metaCols: { label: string; value: string }[] = [
    { label: 'DOCUMENT', value: docNo },
    { label: 'DATE', value: resolvedDate },
    { label: partyLabel, value: resolvedParty },
  ];
  if (opts.dueDate?.trim()) {
    metaCols.push({ label: isQuotation ? 'VALID UNTIL' : 'DUE DATE', value: opts.dueDate.trim() });
  } else if (opts.originalDocumentNo?.trim()) {
    metaCols.push({ label: 'ORIGINAL DOC', value: opts.originalDocumentNo.trim() });
  } else if (opts.partyGstin?.trim()) {
    metaCols.push({ label: 'GSTIN', value: opts.partyGstin.trim() });
  }
  const metaPct = Math.max(20, Math.floor(100 / metaCols.length));
  const metaBarHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f8fafc;border-bottom:1px solid #e2e8f0;"><tr>${metaCols.map((c, i) => `<td width="${metaPct}%" style="width:${metaPct}%;padding:12px 16px;vertical-align:top;${i > 0 ? 'border-left:1px solid #e2e8f0;' : ''}"><div style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.5px;">${esc(c.label)}</div><div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:3px;word-break:break-word;">${esc(c.value)}</div></td>`).join('')}</tr></table>`;

  const sections: string[] = [];

  // 2. Formatted Body
  const bodyHtml = esc(opts.body).replace(/\n/g, '<br/>');
  if (bodyHtml.trim()) {
    sections.push(`<div style="margin:0 0 14px 0;font-size:14px;line-height:1.6;color:#334155;">${bodyHtml}</div>`);
  }

  // 3. Document-Aware 3-Tile KPI Grid
  if (opts.totalAmount || opts.paidAmount || opts.balanceAmount) {
    if (isQuotation) {
      sections.push(kpiGridHtml('Quotation Summary & Estimate', [
        { label: 'Taxable Estimate', value: firstNonEmpty(opts.subtotalAmount, totalStr), note: 'Pre-tax value', color: primary },
        { label: 'Estimated Tax (GST)', value: firstNonEmpty(opts.taxAmount, 'As Applicable'), note: firstNonEmpty(opts.taxBreakup, 'Standard GST'), color: '#0369a1' },
        { label: 'Grand Quote Total', value: totalStr, note: 'Commercial Offer', color: '#16a34a' },
      ]));
    } else if (isPurchase) {
      sections.push(kpiGridHtml('Purchase Bill & Disbursement Summary', [
        { label: 'Total Bill Amount', value: totalStr, note: 'Verified Bill', color: primary },
        { label: 'Amount Disbursed', value: paidStr, note: zeroBal && totalNum > 0 ? 'SETTLED' : paidNum > 0 ? 'Part Settled' : 'Unpaid', color: '#16a34a' },
        { label: 'Balance Payable', value: balanceStr, note: zeroBal ? 'Settled' : 'Payable', color: balColor },
      ]));
    } else if (isReturn) {
      sections.push(kpiGridHtml('Return & Credit Adjustment Summary', [
        { label: 'Return / Credit Value', value: totalStr, note: firstNonEmpty(opts.originalDocumentNo, 'Credit Note'), color: primary },
        { label: 'Adjusted / Refunded', value: paidStr, note: zeroBal && totalNum > 0 ? 'SETTLED' : 'Processed', color: '#16a34a' },
        { label: 'Pending Settlement', value: balanceStr, note: zeroBal ? 'Closed' : 'Open Balance', color: balColor },
      ]));
    } else {
      sections.push(kpiGridHtml(docLabel.includes('RECEIPT') ? 'Remittance & Settlement Breakdown' : 'Invoice & Payment Summary', [
        { label: 'Total Invoice Amount', value: totalStr, note: 'Billed Total', color: primary },
        { label: 'Amount Received', value: paidStr, note: zeroBal && totalNum > 0 ? 'SETTLED' : paidNum > 0 ? 'Partial Receipt' : 'Pending', color: '#16a34a' },
        { label: 'Balance Due', value: balanceStr, note: zeroBal ? 'Paid in Full' : 'Balance Payable', color: balColor },
      ]));
    }
  }

  // 4. Itemized Line Schedule Table (up to 8 rows) OR Tax & Settlement Particulars
  const items = opts.lineItems ?? [];
  if (items.length > 0) {
    const shown = items.slice(0, 8);
    const tbody = shown.map((it, r) => `<tr style="${r % 2 === 1 ? 'background-color:#f8fafc;' : ''}"><td style="padding:8px 10px;font-size:12px;color:#1e293b;border-bottom:1px solid #f1f5f9;">${esc(it.description || '-')}</td><td style="padding:8px 10px;font-size:12px;color:#1e293b;border-bottom:1px solid #f1f5f9;">${esc(it.hsnSac || '-')}</td><td style="padding:8px 10px;font-size:12px;font-weight:600;color:#0f172a;text-align:right;border-bottom:1px solid #f1f5f9;">${esc(it.quantity || '-')}</td><td style="padding:8px 10px;font-size:12px;font-weight:600;color:#0f172a;text-align:right;border-bottom:1px solid #f1f5f9;">${esc(it.gst || '-')}</td><td style="padding:8px 10px;font-size:12px;font-weight:600;color:#0f172a;text-align:right;border-bottom:1px solid #f1f5f9;">${esc(it.total || '-')}</td></tr>`).join('');
    const footerParts: string[] = [];
    if (opts.subtotalAmount) footerParts.push(`Taxable Subtotal: ${opts.subtotalAmount}`);
    if (opts.taxAmount) footerParts.push(`Total GST: ${opts.taxAmount}${opts.taxBreakup ? ` (${opts.taxBreakup})` : ''}`);
    if (items.length > 8) footerParts.push(`Showing first 8 of ${items.length} items — full schedule attached in PDF.`);
    const footerNote = footerParts.length > 0 ? `<div style="background-color:#f8fafc;padding:8px 12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">${esc(footerParts.join('  |  '))}</div>` : '';
    sections.push(`<div style="margin:16px 0;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background-color:#ffffff;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f1f5f9;border-bottom:1px solid #e2e8f0;"><tr><td style="padding:9px 14px;font-size:11px;font-weight:700;color:${primary};text-transform:uppercase;letter-spacing:0.5px;">Itemized Line Schedule (${items.length})</td><td style="padding:9px 14px;text-align:right;font-size:11px;font-weight:600;color:#475569;">${isQuotation ? 'Quoted Items' : 'GST Included'}</td></tr></table><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;"><thead><tr style="background-color:#f8fafc;"><th style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-align:left;border-bottom:1px solid #cbd5e1;width:38%;">Item / Description</th><th style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-align:left;border-bottom:1px solid #cbd5e1;width:14%;">HSN/SAC</th><th style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-align:right;border-bottom:1px solid #cbd5e1;width:14%;">Qty</th><th style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-align:right;border-bottom:1px solid #cbd5e1;width:16%;">GST</th><th style="padding:8px 10px;font-size:11px;font-weight:700;color:#475569;text-align:right;border-bottom:1px solid #cbd5e1;width:18%;">Amount</th></tr></thead><tbody>${tbody}</tbody></table>${footerNote}</div>`);
  } else {
    const particulars: { label: string; value: string; mono?: boolean }[] = [];
    if (opts.partyGstin?.trim()) particulars.push({ label: 'Party GSTIN', value: opts.partyGstin.trim(), mono: true });
    if (opts.subtotalAmount?.trim()) particulars.push({ label: 'Taxable Value', value: opts.subtotalAmount.trim() });
    if (opts.taxAmount?.trim()) particulars.push({ label: 'Tax / GST Total', value: `${opts.taxAmount.trim()}${opts.taxBreakup ? ` (${opts.taxBreakup.trim()})` : ''}` });
    if (opts.paymentMode?.trim()) particulars.push({ label: 'Settlement Mode', value: opts.paymentMode.trim() });
    if (opts.paymentReference?.trim()) particulars.push({ label: 'Bank Reference / UTR', value: opts.paymentReference.trim(), mono: true });
    if (opts.originalDocumentNo?.trim()) particulars.push({ label: 'Original Reference Doc', value: opts.originalDocumentNo.trim(), mono: true });
    if (particulars.length > 0) sections.push(kvSectionHtml('Tax & Settlement Particulars', primary, particulars));
  }

  // 5. Dual-Bank Split Panel (Settlements) OR Company Payment Instructions (Unpaid Sales / Quotes)
  const hasBankInfo = Boolean(opts.bankName?.trim() || opts.accountNumber?.trim() || opts.ifsc?.trim() || opts.upiId?.trim());
  if ((opts.hasDualBank || isSettlement) && hasBankInfo) {
    const leftRows = [
      { label: 'Bank', value: firstNonEmpty(opts.bankName, 'Company Bank Account') },
      { label: 'A/C No', value: firstNonEmpty(opts.accountNumber, '-'), mono: true },
      { label: 'IFSC', value: firstNonEmpty(opts.ifsc, '-'), mono: true },
    ];
    const rightRows = [
      { label: 'Payer', value: resolvedParty },
      { label: 'Reference / UTR', value: firstNonEmpty(opts.paymentReference, docNo), mono: true },
      { label: 'Channel', value: firstNonEmpty(opts.paymentMode, 'Bank Statement Reconciliation') },
    ];
    sections.push(`<div style="margin:16px 0;"><div style="font-size:11px;font-weight:700;color:#475569;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:8px;">Bank Settlement &amp; Reconciliation Record</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:separate;border-spacing:8px 0;margin:0 -8px;"><tr><td width="50%" style="width:50%;vertical-align:top;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background-color:#ffffff;"><div style="background-color:#f1f5f9;padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:${primary};text-transform:uppercase;">Beneficiary Bank (${esc(company)})</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${leftRows.map((r, i) => kvRowHtml(r.label, r.value, Boolean(r.mono), undefined, undefined, i + 1 < leftRows.length)).join('')}</table></td><td width="50%" style="width:50%;vertical-align:top;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;background-color:#ffffff;"><div style="background-color:#f0fdf4;padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:#16a34a;text-transform:uppercase;">Remitter / Match Details</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${rightRows.map((r, i) => kvRowHtml(r.label, r.value, Boolean(r.mono), undefined, undefined, i + 1 < rightRows.length)).join('')}</table></td></tr></table></div>`);
  } else if (((isSalesInvoice && !zeroBal) || isQuotation) && hasBankInfo) {
    const bankRows: { label: string; value: string; mono?: boolean; fg?: string; bg?: string }[] = [
      { label: 'Beneficiary Name', value: firstNonEmpty(opts.bankHolder, company) },
    ];
    if (opts.bankName?.trim()) bankRows.push({ label: 'Bank Name', value: opts.bankName.trim() });
    if (opts.accountNumber?.trim()) bankRows.push({ label: 'Account Number', value: opts.accountNumber.trim(), mono: true });
    if (opts.ifsc?.trim()) bankRows.push({ label: 'IFSC Code', value: opts.ifsc.trim(), mono: true });
    if (opts.upiId?.trim()) bankRows.push({ label: 'UPI Payment ID', value: opts.upiId.trim(), mono: true, fg: '#0369a1', bg: '#e0f2fe' });
    bankRows.push({ label: 'Payment Reference', value: docNo, mono: true });
    sections.push(kvSectionHtml(isQuotation ? 'Bank & Remittance Details (For Order Confirmation)' : 'Payment & Remittance Instructions', primary, bankRows));
  }

  // 6. Live Status Portal CTA
  if (safeHttpUrl(opts.publicStatusUrl)) {
    const url = esc((opts.publicStatusUrl ?? '').trim());
    sections.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 8px 0;"><tr><td align="center"><a href="${url}" target="_blank" style="display:inline-block;background-color:${primary};color:#ffffff;font-weight:700;font-size:13px;text-decoration:none;padding:12px 24px;border-radius:8px;letter-spacing:0.3px;">VIEW LIVE PAYMENT &amp; INVOICE STATUS</a><div style="font-size:11px;color:#64748b;margin-top:6px;">Click anytime to view real-time settlement and payment reconciliation in our portal</div></td></tr></table>`);
  }

  // 7. Signature & Office Address Block
  if (opts.signatureDataUrl || opts.address?.trim()) {
    const sigImg = opts.signatureDataUrl
      ? `<div style="margin-bottom:8px;"><img src="${esc(opts.signatureDataUrl)}" alt="Authorized Signature" style="max-height:72px;max-width:220px;object-fit:contain;display:block;" /></div>`
      : '';
    const addrLine = opts.address?.trim()
      ? `<div style="font-size:11px;color:#64748b;line-height:1.45;">${esc(opts.address.trim())}</div>`
      : '';
    sections.push(`<div style="margin-top:18px;padding-top:14px;border-top:1px dashed #cbd5e1;">${sigImg}${addrLine}</div>`);
  }

  // 8. Branded Contact Footer
  const footerParts: string[] = [];
  if (!opts.signatureDataUrl && opts.address?.trim()) footerParts.push(opts.address.trim());
  if (opts.phone?.trim()) footerParts.push(`Phone: ${opts.phone.trim()}`);
  if (opts.email?.trim()) footerParts.push(`Email: ${opts.email.trim()}`);
  if (opts.website?.trim()) {
    const w = opts.website.trim();
    footerParts.push(w.startsWith('http://') || w.startsWith('https://') ? w : `https://${w}`);
  }
  const footerMeta = footerParts.join(' • ');
  const preheader = `${docLabel} ${docNo} — ${resolvedParty} • Total ${totalStr}${!zeroBal && opts.balanceAmount ? ` • Balance ${balanceStr}` : ''}`;

  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${esc(opts.subject)}</title></head><body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1e293b;"><div style="display:none;font-size:1px;color:#f1f5f9;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${esc(preheader)}</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:#f1f5f9;"><tr><td align="center" style="padding:20px 12px;"><table role="presentation" width="640" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:640px;background-color:#ffffff;border-radius:12px;border:1px solid #e2e8f0;overflow:hidden;"><tr><td bgcolor="${primary}" style="background-color:${primary};padding:20px 24px;color:#ffffff;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle;text-align:left;"><div style="font-size:10px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#e2e8f0;margin-bottom:4px;">${esc(docLabel)}</div><h2 style="margin:0;font-size:20px;line-height:1.25;font-weight:700;color:#ffffff;">${esc(company)}</h2><div style="font-size:12px;color:#e2e8f0;margin-top:4px;letter-spacing:0.2px;">${esc(tagline)}</div></td><td style="vertical-align:middle;text-align:right;padding-left:12px;white-space:nowrap;"><span style="display:inline-block;background-color:${badgeBg};border:1px solid #cbd5e1;color:#ffffff;padding:5px 12px;border-radius:9999px;font-size:11px;font-weight:700;letter-spacing:0.4px;text-transform:uppercase;">${esc(badgeText)}</span></td></tr></table></td></tr><tr><td style="padding:0;">${metaBarHtml}</td></tr><tr><td style="padding:22px 24px;font-size:14px;line-height:1.6;color:#334155;">${sections.join('')}</td></tr><tr><td bgcolor="#f8fafc" style="background-color:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 24px;text-align:center;"><div style="font-size:12px;font-weight:600;color:#475569;">Generated automatically by ${esc(company)} ERP</div>${footerMeta ? `<div style="font-size:11px;color:#64748b;margin-top:4px;">${esc(footerMeta)}</div>` : ''}</td></tr></table></td></tr></table></body></html>`;
}
