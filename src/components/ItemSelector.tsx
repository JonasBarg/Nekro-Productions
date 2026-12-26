import { useState, useMemo, useRef, useEffect, useLayoutEffect } from 'react';
import { Search, ChevronDown, X, Check } from 'lucide-react';
import { usePlannerStore } from '../stores/plannerStore';
import { allItems, getItem, isCraftable } from '../data';
import type { Item } from '../data/types';

const TARGET_ITEMS = allItems.filter((i) => isCraftable(i.id));

function fuzzyMatch(query: string, name: string): number {
  if (!query) return 1;
  const q = query.toLowerCase();
  const n = name.toLowerCase();
  if (n.includes(q)) return n.startsWith(q) ? 0 : 0.5;
  // ordered char match
  let j = 0;
  for (let i = 0; i < n.length && j < q.length; i++) {
    if (n[i] === q[j]) j++;
  }
  return j === q.length ? 2 : -1;
}

export default function ItemSelector() {
  const targetId = usePlannerStore((s) => s.targetItemId);
  const setTarget = usePlannerStore((s) => s.setTarget);
  const current = targetId ? getItem(targetId) : null;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // sets scrollTop itself: scrollIntoView with "center" would also shift the page layout
  useLayoutEffect(() => {
    const list = listRef.current;
    const selected = list?.querySelector('[aria-selected="true"]');
    if (!open || !list || !selected) return;
    const item = selected.getBoundingClientRect();
    list.scrollTop += item.top - list.getBoundingClientRect().top - (list.clientHeight - item.height) / 2;
  }, [open]);

  useEffect(() => {
    if (open) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open]);

  // close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const filtered = useMemo(() => {
    // If no query, show a larger alphabetical list so the user can browse
    // rather than only seeing the very first few items.
    if (!query.trim()) {
      return TARGET_ITEMS.slice()
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((item) => ({ item, score: 0 }));
    }

    const results: Array<{ item: Item; score: number }> = [];
    for (const item of TARGET_ITEMS) {
      const score = fuzzyMatch(query, item.name);
      if (score >= 0) results.push({ item, score });
    }
    results.sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name));
    return results.slice(0, 12);
  }, [query]);

  const changeQuery = (value: string) => {
    setQuery(value);
    setActive(0);
  };

  const select = (item: Item) => {
    setTarget(item.id);
    setOpen(false);
    changeQuery('');
  };

  const onSearchKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[active]) select(filtered[active].item);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  const toggle = () => {
    // opens on the full list with the current item highlighted
    setQuery('');
    setActive(Math.max(0, TARGET_ITEMS.findIndex((i) => i.id === targetId)));
    setOpen((o) => !o);
  };

  return (
    <div ref={containerRef} className="relative w-full min-w-[260px]">
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 rounded-md border border-border bg-bg-card px-3 py-2 text-left text-sm text-text-primary shadow-sm hover:border-accent focus:outline-none ${open ? '' : 'focus-visible:ring-2 focus-visible:ring-accent'}`}
      >
        <span className="flex items-center gap-2">
          <span className="truncate">{current ? current.name : 'Select item...'}</span>
        </span>
        <ChevronDown className="h-4 w-4 text-text-secondary" />
      </button>

      {open && (
        <div className="absolute top-full z-20 mt-1 w-full overflow-hidden rounded-md border border-accent bg-bg-card shadow-lg">
          <div className="flex items-center gap-2 border-b border-border px-2 py-1.5">
            <Search className="h-4 w-4 text-text-secondary" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder="Search items..."
              className="flex-1 bg-transparent text-sm text-text-primary outline-none placeholder:text-text-secondary"
            />
            {query && (
              <button
                type="button"
                onClick={() => changeQuery('')}
                className="rounded p-0.5 text-text-secondary hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <ul ref={listRef} role="listbox" aria-label="Items" className="max-h-72 overflow-y-auto p-1 text-sm">
            {filtered.length === 0 ? (
              <li className="px-2 py-3 text-sm text-text-secondary">No matches</li>
            ) : (
              filtered.map(({ item }, index) => (
                <li key={item.id} role="option" aria-selected={item.id === targetId}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      select(item);
                    }}
                    onMouseMove={() => setActive(index)}
                    className={`flex w-full items-center gap-3 rounded px-2 py-1.5 text-left text-text-primary transition-colors ${item.id === targetId ? 'bg-accent-soft' : index === active ? 'bg-bg' : ''}`}
                  >
                    <span className="flex-1 truncate">{item.name}</span>
                    {item.isFluid && <span className="text-xs text-fluid">💧</span>}
                    {item.isRaw && <span className="text-xs text-raw">⛏️</span>}
                    <Check className={`h-3.5 w-3.5 shrink-0 text-accent ${item.id === targetId ? '' : 'invisible'}`} />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
