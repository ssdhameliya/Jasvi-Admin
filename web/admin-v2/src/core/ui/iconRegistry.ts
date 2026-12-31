import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  BarChart3,
  Barcode,
  Bell,
  BookOpen,
  Bot,
  Boxes,
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  CreditCard,
  Database,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderOpen,
  History,
  IndianRupee,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  Link2,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  MessageSquare,
  Package,
  Paperclip,
  Pencil,
  Percent,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Scale,
  Search,
  Send,
  Settings,
  Shield,
  ShoppingCart,
  Store,
  Tag,
  Trash2,
  Truck,
  Upload,
  UserCheck,
  Users,
  Wallet,
  Warehouse,
  Wrench,
  XCircle,
} from 'lucide-react';

export type SemanticTone =
  | 'primary'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'indigo'
  | 'purple'
  | 'teal'
  | 'orange'
  | 'pink'
  | 'neutral';

export interface IconEntry {
  icon: LucideIcon;
  tone: SemanticTone;
  label: string;
}

/**
 * Rule 9 (Icon Uniformity): Every identical action/entity across the entire app
 * resolves from this single registry.
 */
export const ICON_REGISTRY = {
  view: { icon: Eye, tone: 'indigo', label: 'View' },
  edit: { icon: Pencil, tone: 'info', label: 'Edit' },
  delete: { icon: Trash2, tone: 'danger', label: 'Delete' },
  create: { icon: Plus, tone: 'primary', label: 'Create' },
  save: { icon: Save, tone: 'success', label: 'Save' },
  cancel: { icon: Ban, tone: 'neutral', label: 'Cancel' },
  approve: { icon: CheckCircle2, tone: 'success', label: 'Approve' },
  reject: { icon: XCircle, tone: 'danger', label: 'Reject' },
  duplicate: { icon: Copy, tone: 'indigo', label: 'Duplicate' },
  refresh: { icon: RefreshCw, tone: 'primary', label: 'Refresh' },
  print: { icon: Printer, tone: 'neutral', label: 'Print' },
  pdf: { icon: FileText, tone: 'danger', label: 'PDF' },
  excel: { icon: FileSpreadsheet, tone: 'success', label: 'Excel' },
  export: { icon: Download, tone: 'teal', label: 'Export' },
  import: { icon: Upload, tone: 'teal', label: 'Import' },
  email: { icon: Mail, tone: 'purple', label: 'Email' },
  whatsapp: { icon: MessageCircle, tone: 'success', label: 'WhatsApp' },
  payment: { icon: CreditCard, tone: 'success', label: 'Record Payment' },
  return: { icon: RotateCcw, tone: 'warning', label: 'Return' },
  audit: { icon: History, tone: 'indigo', label: 'Audit Trail' },
  barcode: { icon: Barcode, tone: 'indigo', label: 'Barcode' },
  qr: { icon: QrCode, tone: 'purple', label: 'QR Code' },
  attachment: { icon: Paperclip, tone: 'teal', label: 'Attachment' },
  link: { icon: Link2, tone: 'info', label: 'Linked Records' },
  send: { icon: Send, tone: 'primary', label: 'Send' },
  filter: { icon: Filter, tone: 'info', label: 'Filter' },
  search: { icon: Search, tone: 'primary', label: 'Search' },
  calendar: { icon: Calendar, tone: 'purple', label: 'Date' },
  clock: { icon: Clock, tone: 'info', label: 'Time' },
  amount: { icon: IndianRupee, tone: 'success', label: 'Amount' },
  tax: { icon: Percent, tone: 'warning', label: 'Tax / GST' },
  wallet: { icon: Wallet, tone: 'orange', label: 'Balance' },
  bank: { icon: Landmark, tone: 'purple', label: 'Bank' },
  ledger: { icon: BookOpen, tone: 'indigo', label: 'Ledger' },
  statement: { icon: BarChart3, tone: 'teal', label: 'Financials' },
  reconcile: { icon: Scale, tone: 'teal', label: 'Reconcile' },
  sales: { icon: Receipt, tone: 'primary', label: 'Sales' },
  purchase: { icon: ShoppingCart, tone: 'orange', label: 'Purchase' },
  quotation: { icon: FileCheck2, tone: 'indigo', label: 'Quotation' },
  challan: { icon: Truck, tone: 'teal', label: 'Dispatch' },
  customer: { icon: Users, tone: 'info', label: 'Customer' },
  supplier: { icon: Store, tone: 'orange', label: 'Supplier' },
  inventory: { icon: Boxes, tone: 'teal', label: 'Inventory' },
  item: { icon: Package, tone: 'indigo', label: 'Item' },
  warehouse: { icon: Warehouse, tone: 'orange', label: 'Godown' },
  company: { icon: Building2, tone: 'primary', label: 'Company' },
  phone: { icon: Phone, tone: 'success', label: 'Phone' },
  security: { icon: Shield, tone: 'danger', label: 'Security' },
  lock: { icon: Lock, tone: 'warning', label: 'Locked' },
  logout: { icon: LogOut, tone: 'danger', label: 'Logout' },
  key: { icon: KeyRound, tone: 'warning', label: 'Access Key' },
  userCheck: { icon: UserCheck, tone: 'success', label: 'Approvals' },
  makerChecker: { icon: ClipboardCheck, tone: 'warning', label: 'Maker/Checker' },
  settings: { icon: Settings, tone: 'neutral', label: 'Settings' },
  database: { icon: Database, tone: 'teal', label: 'Backup' },
  dashboard: { icon: LayoutDashboard, tone: 'primary', label: 'Dashboard' },
  notification: { icon: Bell, tone: 'warning', label: 'Notifications' },
  chat: { icon: MessageSquare, tone: 'purple', label: 'Team Chat' },
  ai: { icon: Bot, tone: 'primary', label: 'AI Assistant' },
  activity: { icon: Activity, tone: 'info', label: 'Activity' },
  warning: { icon: AlertTriangle, tone: 'warning', label: 'Warning' },
  transfer: { icon: ArrowLeftRight, tone: 'info', label: 'Transfer' },
  folder: { icon: FolderOpen, tone: 'indigo', label: 'Folder' },
  layers: { icon: Layers, tone: 'purple', label: 'Layers' },
  tag: { icon: Tag, tone: 'pink', label: 'Tag' },
  diagnostic: { icon: Wrench, tone: 'orange', label: 'Diagnostics' },
} as const satisfies Record<string, IconEntry>;

export type IconKey = keyof typeof ICON_REGISTRY;

export function getIconEntry(key: IconKey): IconEntry {
  return ICON_REGISTRY[key];
}
