import { X } from 'lucide-react';
import { QUICK_DATE_PRESETS, type QuickDatePreset } from '../../core/clock/businessClock';

export function QuickDatePresetsBar({
  value,
  onChange,
}: {
  value: QuickDatePreset;
  onChange: (preset: QuickDatePreset) => void;
}) {
  return (
    <div className="erp-preset-bar" role="group" aria-label="Quick date presets">
      {QUICK_DATE_PRESETS.map((preset) => (
        <button
          key={preset.key}
          type="button"
          className="erp-preset-btn"
          data-active={value === preset.key}
          onClick={() => onChange(preset.key)}
        >
          {preset.label}
        </button>
      ))}
    </div>
  );
}

export interface FilterChip {
  id: string;
  label: string;
  value: string;
}

export function ActiveFilterChips({
  chips,
  onRemove,
  onClearAll,
}: {
  chips: readonly FilterChip[];
  onRemove: (id: string) => void;
  onClearAll?: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <div className="erp-preset-bar" aria-label="Active filters">
      {chips.map((chip) => (
        <span key={chip.id} className="erp-chip">
          <span>{chip.label}:</span>
          <strong>{chip.value}</strong>
          <button type="button" className="erp-chip-close" aria-label={`Remove ${chip.label}`} onClick={() => onRemove(chip.id)}>
            <X size={12} />
          </button>
        </span>
      ))}
      {onClearAll && chips.length > 1 ? (
        <button type="button" className="erp-preset-btn" onClick={onClearAll}>
          Clear all
        </button>
      ) : null}
    </div>
  );
}
