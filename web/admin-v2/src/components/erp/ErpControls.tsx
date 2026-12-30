import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { getIconEntry, type IconKey, type SemanticTone } from '../../core/ui/iconRegistry';
import { statusTone } from '../../core/ui/semanticRegistry';
import { formatBusinessDate } from '../../core/clock/businessClock';

export const BUTTON_ROLES = [
  'primary',
  'secondary',
  'save',
  'approve',
  'create',
  'edit',
  'view',
  'delete',
  'reject',
  'export',
  'warning',
  'comms',
  'ghost',
] as const;

export type ButtonRole = (typeof BUTTON_ROLES)[number];

export function ErpIcon({
  name,
  size = 15,
  tone,
}: {
  name: IconKey;
  size?: number;
  tone?: SemanticTone;
}) {
  const entry = getIconEntry(name);
  const Icon = entry.icon;
  const resolvedTone = tone ?? entry.tone;
  return <Icon size={size} className={`erp-fg-${resolvedTone}`} aria-hidden="true" />;
}

export interface ErpButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  roleVariant?: ButtonRole;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconKey;
}

export function ErpButton({
  roleVariant = 'primary',
  size = 'md',
  icon,
  children,
  className = '',
  type = 'button',
  ...props
}: ErpButtonProps) {
  const sizeClass = size === 'sm' ? 'erp-btn-sm' : size === 'lg' ? 'erp-btn-lg' : '';
  const iconEntry = icon ? getIconEntry(icon) : null;
  const IconComp = iconEntry?.icon;
  return (
    <button type={type} className={`erp-btn erp-btn-${roleVariant} ${sizeClass} ${className}`.trim()} {...props}>
      {IconComp ? <IconComp size={size === 'sm' ? 13 : 15} aria-hidden="true" /> : null}
      {children}
    </button>
  );
}

export function StatusBadge({ status, tone, icon }: { status: string; tone?: SemanticTone; icon?: IconKey }) {
  const resolved = tone ?? statusTone(status);
  const IconComp = icon ? getIconEntry(icon).icon : null;
  return (
    <span className={`erp-badge erp-tone-${resolved}`}>
      {IconComp ? <IconComp size={12} aria-hidden="true" /> : null}
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function FormField({
  label,
  icon,
  tone,
  required,
  error,
  hint,
  htmlFor,
  children,
}: {
  label: string;
  icon?: IconKey;
  tone?: SemanticTone;
  required?: boolean;
  error?: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="erp-field">
      <label className="erp-field-label" htmlFor={htmlFor}>
        {icon ? <ErpIcon name={icon} size={13} tone={tone} /> : null}
        <span>
          {label}
          {required ? <span className="erp-fg-danger"> *</span> : null}
        </span>
      </label>
      {children}
      {error ? <span className="erp-field-error">{error}</span> : hint ? <span className="erp-field-hint">{hint}</span> : null}
    </div>
  );
}

export function ErpInput({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`erp-input ${className}`.trim()} {...props} />;
}

export function ErpSelect({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={`erp-select ${className}`.trim()} {...props}>
      {children}
    </select>
  );
}

export function ErpTextarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`erp-textarea ${className}`.trim()} {...props} />;
}

export function ErpDatePicker({
  value,
  onChange,
  id,
  disabled,
}: {
  value: string;
  onChange: (isoDate: string) => void;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <div className="erp-field">
      <input
        id={id}
        type="date"
        className="erp-input"
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      {value ? <span className="erp-field-hint">Display: {formatBusinessDate(value)}</span> : null}
    </div>
  );
}
