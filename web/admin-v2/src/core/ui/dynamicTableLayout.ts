/**
 * Single, low-cost dynamic column-width authority for every Admin v2 ErpDataTable.
 * 1:1 TypeScript port of Jasvi-Desktop's DynamicTableLayoutManager.java.
 *
 * - Normal viewport (`floorTotal <= available`): distributes extra width above
 *   semantic floors using `flexWeight` (wide for names/descriptions/addresses,
 *   compact for dates/statuses/qty/tax).
 * - Narrow viewport (`floorTotal > available`, e.g. 1280-1440px laptops, open
 *   sidebar, split drawers): proportionally compresses non-action columns while
 *   keeping 100% of headers and the `Actions` button completely visible.
 * - Ultra-narrow fallback (`< sum(hardFloors)`): returns exact hard-floor pixel
 *   widths so `.erp-table-scroll` scrolls cleanly while sticky `Actions` stays
 *   pinned on the right edge.
 */

export interface DynamicColumnInput {
  id: string;
  header: string;
  weightHint?: number;
}

export interface DynamicTableLayoutResult {
  widths: number[];
  totalWidth: number;
  requiresScroll: boolean;
}

export const ACTION_CONTROL_MIN_WIDTH = 114;
export const ACTION_CONTROL_COMPACT_WIDTH = 98;
const MIN_READABLE_COLUMN = 56;
const ABSOLUTE_MIN_COLUMN = 42;
const SELECT_COL_WIDTH = 38;
const SELECT_LABELED_WIDTH = 68;

function estimateTextWidth(text: string, charPx = 7.4): number {
  if (!text) return 0;
  let px = 0;
  for (const ch of text) {
    if (ch === 'I' || ch === 'i' || ch === 'l' || ch === '.' || ch === ',' || ch === ' ') {
      px += charPx * 0.52;
    } else if (ch === 'W' || ch === 'M' || ch === '₹' || ch === '%') {
      px += charPx * 1.25;
    } else if (ch >= 'A' && ch <= 'Z') {
      px += charPx * 1.08;
    } else {
      px += charPx * 0.92;
    }
  }
  return Math.ceil(px);
}

function longestWordWidth(heading: string): number {
  let max = 0;
  for (const token of heading.trim().split(/\s+/)) {
    if (token) max = Math.max(max, estimateTextWidth(token));
  }
  return max;
}

export function isActionColumn(id: string, header: string): boolean {
  const key = `${id} ${header}`.toLowerCase();
  return id.toLowerCase() === 'actions' || id.toLowerCase() === 'action' || key.includes('actions');
}

export function isSelectionColumn(id: string, header: string): boolean {
  const h = header.trim().toLowerCase();
  const key = id.toLowerCase();
  return key === '__select' || key === 'select' || h === 'select' || h === '✓';
}

function isLongTextColumn(key: string): boolean {
  return (
    key.includes('customer') ||
    key.includes('supplier') ||
    key.includes('description') ||
    key.includes('address') ||
    key.includes('notes') ||
    key.includes('remarks') ||
    key.includes('narration') ||
    key.includes('item name') ||
    key.includes('party') ||
    key.includes('details') ||
    key.includes('explanation') ||
    key.includes('guidance') ||
    key.includes('summary')
  );
}

function readableMinimum(id: string, header: string): number {
  const key = `${id} ${header}`.toLowerCase();
  if (isActionColumn(id, header)) return ACTION_CONTROL_MIN_WIDTH;
  if (isSelectionColumn(id, header)) return header.trim().toLowerCase() === 'select' ? SELECT_LABELED_WIDTH : SELECT_COL_WIDTH;
  if (key.includes('recipient')) return 190;
  if (key.includes('error')) return 180;
  if (key.includes('subject')) return 170;
  if (key.includes('date & time') || key.includes('date and time') || key.includes('timestamp')) return 146;
  if (key.includes('gstin')) return 142;
  if (key.includes('invoice') || key.includes('reference') || key.includes('document no') || key.includes('voucher')) return 132;
  if (key.includes('email')) return 120;
  if (isLongTextColumn(key)) return 122;
  if (key.includes('mobile') || key.includes('phone')) return 106;
  if (key.includes('amount') || key.includes('balance') || key.includes('paid') || key.includes('pending') || key.includes('total') || key.includes('rate') || key.includes('value')) return 98;
  if (key.includes('date') || key.includes('due')) return 96;
  if (key.includes('status') || key.includes('return')) return 94;
  if (key.includes('qty') || key.includes('quantity') || key.includes('disc') || key.includes('gst')) return 72;
  if (key === '#' || key === 'idx') return 44;
  return Math.max(MIN_READABLE_COLUMN, 76);
}

function denseFloor(id: string, header: string): number {
  const key = `${id} ${header}`.toLowerCase();
  if (isActionColumn(id, header)) return ACTION_CONTROL_COMPACT_WIDTH;
  if (isSelectionColumn(id, header)) return header.trim().toLowerCase() === 'select' ? 58 : SELECT_COL_WIDTH;
  if (key === '#' || key === 'idx') return 38;
  if (key.includes('gstin')) return 118;
  if (key.includes('recipient')) return 140;
  if (key.includes('invoice') || key.includes('reference') || key.includes('document no')) return 104;
  if (isLongTextColumn(key)) return 96;
  if (key.includes('mobile') || key.includes('phone')) return 88;
  if (key.includes('date') || key.includes('due')) return 80;
  if (key.includes('amount') || key.includes('total') || key.includes('balance') || key.includes('paid') || key.includes('pending') || key.includes('value')) return 78;
  if (key.includes('status') || key.includes('return')) return 76;
  if (key.includes('qty') || key.includes('quantity') || key.includes('disc') || key.includes('gst')) return 56;
  return 60;
}

function flexWeight(id: string, header: string, weightHint?: number): number {
  const key = `${id} ${header}`.toLowerCase();
  if (isActionColumn(id, header) || isSelectionColumn(id, header)) return 0.25;
  if (key === '#' || key === 'idx') return 0.3;
  const base = isLongTextColumn(key)
    ? 3.0
    : key.includes('recipient')
      ? 2.4
      : key.includes('subject') || key.includes('error')
        ? 2.1
        : key.includes('email') || key.includes('invoice') || key.includes('reference') || key.includes('document') || key.includes('code') || key.includes('gstin')
          ? 1.7
          : key.includes('date & time') || key.includes('timestamp')
            ? 1.4
            : key.includes('date') || key.includes('status') || key.includes('qty') || key.includes('quantity') || key.includes('tax') || key.includes('gst') || key.includes('percent')
              ? 0.9
              : 1.25;
  // Blend optional soft hint without letting tiny manual percentages crush critical columns.
  if (weightHint && Number.isFinite(weightHint) && weightHint > 0) {
    return Math.max(0.5, base * 0.7 + (weightHint / 8) * 0.3);
  }
  return base;
}

/**
 * Computes exact pixel column widths matching Jasvi-Desktop DynamicTableLayoutManager.
 */
export function computeDynamicColumnWidths(
  columns: readonly DynamicColumnInput[],
  availableWidth: number
): DynamicTableLayoutResult {
  const n = columns.length;
  if (n === 0) return { widths: [], totalWidth: 0, requiresScroll: false };

  const available = Math.max(0, Math.floor(availableWidth));
  const profiles = columns.map((col) => {
    const heading = (col.header ?? '').trim();
    // Reserve ~16px for the semantic header icon + gap so icons never cause header clipping.
    const minWord = heading ? longestWordWidth(heading.toUpperCase()) + 34 : 0;
    const isAct = isActionColumn(col.id, heading);
    const isSel = isSelectionColumn(col.id, heading);
    const floor = isAct
      ? ACTION_CONTROL_MIN_WIDTH
      : isSel
        ? readableMinimum(col.id, heading)
        : Math.max(readableMinimum(col.id, heading), heading.includes(' ') ? Math.min(minWord + 12, 138) : Math.min(minWord + 4, 136));
    const dense = isAct
      ? ACTION_CONTROL_COMPACT_WIDTH
      : isSel
        ? denseFloor(col.id, heading)
        : Math.max(ABSOLUTE_MIN_COLUMN, Math.min(floor, denseFloor(col.id, heading)));
    const weight = flexWeight(col.id, heading, col.weightHint);
    return { isAct, isSel, floor, dense, weight };
  });

  if (available < 120) {
    const widths = profiles.map((p) => p.dense);
    return { widths, totalWidth: widths.reduce((a, b) => a + b, 0), requiresScroll: true };
  }

  const floorTotal = profiles.reduce((s, p) => s + p.floor, 0);
  const weightTotal = profiles.reduce((s, p) => s + p.weight, 0);

  let widths: number[];
  let requiresScroll = false;

  if (floorTotal <= available) {
    const extra = available - floorTotal;
    widths = profiles.map((p) => p.floor + (weightTotal > 0 ? (extra * p.weight) / weightTotal : 0));
  } else {
    const denseTotal = profiles.reduce((s, p) => s + p.dense, 0);
    if (denseTotal <= available) {
      const extra = available - denseTotal;
      widths = profiles.map((p) => p.dense + (weightTotal > 0 ? (extra * p.weight) / weightTotal : 0));
    } else {
      // Compress non-action, non-select columns gently down to their hard minimum while
      // keeping `Actions` pinned >= ACTION_CONTROL_COMPACT_WIDTH.
      const fixedSum = profiles.reduce((s, p) => s + (p.isAct ? ACTION_CONTROL_COMPACT_WIDTH : p.isSel ? SELECT_COL_WIDTH : 0), 0);
      const flexSum = profiles.reduce((s, p) => s + (p.isAct || p.isSel ? 0 : p.dense), 0);
      const hardFlexFloor = profiles.reduce((s, p) => s + (p.isAct || p.isSel ? 0 : ABSOLUTE_MIN_COLUMN), 0);
      const remaining = Math.max(0, available - fixedSum);

      if (remaining >= hardFlexFloor && flexSum > 0) {
        const scale = remaining / flexSum;
        widths = profiles.map((p) => {
          if (p.isAct) return ACTION_CONTROL_COMPACT_WIDTH;
          if (p.isSel) return SELECT_COL_WIDTH;
          return Math.max(ABSOLUTE_MIN_COLUMN, p.dense * scale);
        });
      } else {
        // Ultra-narrow viewport (mobile / tiny split pane): honor hard floors and let
        // horizontal scroll kick in cleanly while `Actions` stays sticky on the right.
        requiresScroll = true;
        widths = profiles.map((p) => (p.isAct ? ACTION_CONTROL_COMPACT_WIDTH : p.isSel ? SELECT_COL_WIDTH : p.dense));
      }
    }
  }

  // Integer pixel rounding + close residual so sum(widths) === available when not scrolling.
  const rounded = widths.map((w) => Math.floor(w));
  if (!requiresScroll) {
    let diff = available - rounded.reduce((a, b) => a + b, 0);
    if (diff > 0) {
      // Distribute extra 1px remainders starting with longest flex columns (never starving Actions).
      const order = profiles
        .map((p, i) => ({ i, w: p.weight }))
        .sort((a, b) => b.w - a.w);
      let k = 0;
      while (diff > 0 && order.length > 0) {
        const entry = order[k % order.length];
        if (!entry) break;
        rounded[entry.i] = (rounded[entry.i] ?? 0) + 1;
        diff -= 1;
        k += 1;
      }
    } else if (diff < 0) {
      let need = -diff;
      for (let i = 0; i < rounded.length && need > 0; i += 1) {
        const prof = profiles[i];
        const min = prof?.isAct ? ACTION_CONTROL_COMPACT_WIDTH : prof?.isSel ? SELECT_COL_WIDTH : ABSOLUTE_MIN_COLUMN;
        const canCut = Math.max(0, (rounded[i] ?? 0) - min);
        const cut = Math.min(canCut, need);
        rounded[i] = (rounded[i] ?? 0) - cut;
        need -= cut;
      }
    }
  }

  return {
    widths: rounded,
    totalWidth: rounded.reduce((a, b) => a + b, 0),
    requiresScroll,
  };
}
