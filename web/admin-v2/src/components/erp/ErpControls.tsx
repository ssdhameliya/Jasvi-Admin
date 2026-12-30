import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { getIconEntry, type IconKey, type SemanticTone } from '../../core/ui/iconRegistry';
import { statusTone } from '../../core/ui/semanticRegistry';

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
    <input
      id={id}
      type="date"
      className="erp-input"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function ErpToggleSwitch({
  checked,
  onChange,
  label,
  description,
  disabled,
  id,
  tone = 'success',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  tone?: SemanticTone;
}) {
  return (
    <label className={`erp-switch ${disabled ? 'erp-switch-disabled' : ''}`.trim()} htmlFor={id}>
      <input
        id={id}
        type="checkbox"
        className="erp-switch-input"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className={`erp-switch-track ${checked ? `erp-switch-on-${tone}` : ''}`.trim()} aria-hidden="true">
        <span className="erp-switch-thumb" />
      </span>
      <span className="erp-switch-copy">
        <span className="erp-switch-label">{label}</span>
        {description ? <span className="erp-field-hint">{description}</span> : null}
      </span>
    </label>
  );
}

export function ErpProgressBar({
  value,
  max = 100,
  tone = 'success',
  label,
}: {
  value: number;
  max?: number;
  tone?: SemanticTone;
  label?: string;
}) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.max(0, Math.min(safeMax, Number.isFinite(value) ? value : 0));
  return (
    <progress
      className={`erp-progress erp-progress-${tone}`.trim()}
      value={clamped}
      max={safeMax}
      aria-label={label ?? 'Progress'}
    />
  );
}

export function ErpPillTab({
  active,
  tone = 'primary',
  icon,
  children,
  onClick,
  id,
}: {
  active: boolean;
  tone?: SemanticTone;
  icon?: IconKey;
  children: ReactNode;
  onClick: () => void;
  id?: string;
}) {
  const iconEntry = icon ? getIconEntry(icon) : null;
  const IconComp = iconEntry?.icon;
  return (
    <button
      id={id}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`settings-pill-tab settings-pill-tab-${tone} ${active ? 'settings-pill-tab-active' : ''}`.trim()}
    >
      {IconComp ? <IconComp size={14} aria-hidden="true" /> : null}
      <span>{children}</span>
    </button>
  );
}

export function ErpFileButton({
  accept,
  onFile,
  label = 'Add / Replace',
  icon = 'import',
  roleVariant = 'primary',
  size = 'sm',
  disabled,
}: {
  accept?: string;
  onFile: (file: File) => void;
  label?: string;
  icon?: IconKey;
  roleVariant?: ButtonRole;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
}) {
  const sizeClass = size === 'sm' ? 'erp-btn-sm' : size === 'lg' ? 'erp-btn-lg' : '';
  const iconEntry = getIconEntry(icon);
  const IconComp = iconEntry.icon;
  return (
    <label className={`erp-btn erp-btn-${roleVariant} ${sizeClass} ${disabled ? 'opacity-50 pointer-events-none' : ''}`.trim()}>
      <IconComp size={size === 'sm' ? 13 : 15} aria-hidden="true" />
      <span>{label}</span>
      <input
        type="file"
        accept={accept}
        disabled={disabled}
        className="erp-sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
