import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

type Props = {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  ariaLabel: string;
  fallbackLabel?: string;
  className?: string;
};

export default function Dropdown({ value, options, onChange, ariaLabel, fallbackLabel, className = '' }: Props) {
  // set while open; the list is fixed to the page so scrolling panels can't clip it
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const [active, setActive] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const open = place !== null;
  const label = options.find((o) => o.value === value)?.label ?? fallbackLabel ?? value;

  const show = () => {
    const r = buttonRef.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const up = below < Math.min(288, options.length * 32 + 10) && above > below;
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setPlace({
      right: document.documentElement.clientWidth - r.right,
      minWidth: r.width,
      maxHeight: Math.min(288, up ? above : below),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
    });
  };

  const close = () => setPlace(null);

  const select = (next: string) => {
    onChange(next);
    close();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const target = e.target as Node;
      if (!listRef.current?.contains(target) && !buttonRef.current?.contains(target)) close();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      if (!open) show();
      else setActive((i) => Math.max(0, Math.min(i + step, options.length - 1)));
    } else if (open && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      select(options[active].value);
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      close();
    }
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={label}
        className={`flex items-center justify-between gap-2 rounded-md border border-border text-left text-sm text-text-primary hover:border-accent focus:outline-none ${open ? '' : 'focus-visible:ring-2 focus-visible:ring-accent'} ${className}`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" />
      </button>

      {place &&
        createPortal(
          <ul
            ref={listRef}
            role="listbox"
            aria-label={ariaLabel}
            style={place}
            onMouseDown={(e) => e.preventDefault()}
            className="fixed z-50 overflow-y-auto rounded-md border border-accent bg-bg-card p-1 text-sm shadow-lg"
          >
            {options.map((option, index) => (
              <li key={option.value} role="option" aria-selected={option.value === value}>
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => select(option.value)}
                  onMouseMove={() => setActive(index)}
                  className={`flex w-full items-center justify-between gap-3 whitespace-nowrap rounded px-2 py-1.5 text-left text-text-primary transition-colors ${option.value === value ? 'bg-accent-soft' : index === active ? 'bg-bg' : ''}`}
                >
                  {option.label}
                  <Check className={`h-3.5 w-3.5 shrink-0 text-accent ${option.value === value ? '' : 'invisible'}`} />
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  );
}
