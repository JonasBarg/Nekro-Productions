import { useState } from 'react';
import { usePlannerStore } from '../stores/plannerStore';

export default function RateInput() {
  const rate = usePlannerStore((s) => s.targetRate);
  const setRate = usePlannerStore((s) => s.setRate);
  const label = '/min';
  // typed text wins while editing, otherwise "0.0" would be wiped on the way to "0.05"
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? (rate <= 0 ? '' : String(rate));

  return (
    <div className="flex items-center gap-2">
      <label className="text-xs font-medium text-text-secondary">Rate</label>
      <div className="inline-flex items-center gap-1 rounded-md border border-border bg-bg-card px-3 py-2 shadow-sm">
        <input
          type="number"
          min={0}
          step={0.1}
          value={value}
          onChange={(e) => {
            setDraft(e.target.value);
            setRate(parseFloat(e.target.value) || 0);
          }}
          onBlur={() => setDraft(null)}
          onFocus={(e) => e.currentTarget.select()}
          // the browser would otherwise step the value on scroll
          onWheel={(e) => e.currentTarget.blur()}
          onKeyDown={(e) => {
            if (['-', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
          }}
          placeholder="10"
          className="w-20 border-none bg-transparent text-sm text-text-primary outline-none placeholder:text-text-secondary/50 no-spin"
          inputMode="decimal"
        />
        <span className="text-sm text-text-secondary">{label}</span>
      </div>
    </div>
  );
}
