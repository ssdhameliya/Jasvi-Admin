import { useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { ErpButton, ErpInput } from './ErpControls';

function splitTokens(raw: string): string[] {
  return raw
    .split(/[;,\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * 1:1 Web port of Jasvi-Desktop RecipientChipBox.java.
 * Splits on Enter, comma, semicolon, or paste; allows 1-click removal and Clear All.
 */
export function RecipientChipInput({
  id,
  value,
  onChange,
  variant = 'EMAIL',
  placeholder,
  disabled,
  error,
}: {
  id?: string;
  value: string;
  onChange: (nextCsv: string) => void;
  variant?: 'EMAIL' | 'WHATSAPP';
  placeholder?: string;
  disabled?: boolean;
  error?: string;
}) {
  const [draft, setDraft] = useState('');
  const chips = splitTokens(value);

  const commit = (raw: string) => {
    const additions = splitTokens(raw);
    if (additions.length === 0) return;
    const seen = new Set(chips.map((c) => c.toLowerCase()));
    const next = [...chips];
    for (const item of additions) {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase());
        next.push(item);
      }
    }
    onChange(next.join(', '));
    setDraft('');
  };

  const removeChip = (idx: number) => {
    onChange(chips.filter((_, i) => i !== idx).join(', '));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
      if (draft.trim()) {
        e.preventDefault();
        commit(draft);
      }
    } else if (e.key === 'Backspace' && !draft && chips.length > 0) {
      removeChip(chips.length - 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (/[;,\n]/.test(text)) {
      e.preventDefault();
      commit(text);
    }
  };

  const tone = variant === 'WHATSAPP' ? 'success' : 'primary';

  return (
    <div className="space-y-1">
      <div className={`erp-card p-1.5 flex flex-wrap items-center gap-1.5 ${error ? 'erp-tone-danger' : ''}`}>
        {chips.map((chip, idx) => (
          <span key={`${chip}-${idx}`} className={`erp-badge erp-tone-${tone} inline-flex items-center gap-1`}>
            <span className="erp-mono">{chip}</span>
            {!disabled ? (
              <ErpButton
                size="sm"
                roleVariant="ghost"
                aria-label={`Remove ${chip}`}
                onClick={() => removeChip(idx)}
              >
                ×
              </ErpButton>
            ) : null}
          </span>
        ))}
        <div className="flex-1 min-w-44">
          <ErpInput
            id={id}
            value={draft}
            disabled={disabled}
            placeholder={placeholder ?? (variant === 'WHATSAPP' ? 'Add phone & press Enter...' : 'Add email & press Enter...')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onBlur={() => {
              if (draft.trim()) commit(draft);
            }}
          />
        </div>
        {chips.length > 1 && !disabled ? (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => onChange('')}>
            Clear All
          </ErpButton>
        ) : null}
      </div>
      {error ? <div className="erp-field-error">{error}</div> : null}
    </div>
  );
}
