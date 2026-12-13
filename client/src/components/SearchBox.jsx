import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import { Search, X } from 'lucide-react';
import { api, toQuery } from '../lib/api.js';
import { fmtDate, priceDisplay } from '../lib/format.js';
import { CategoryBadge, Spinner } from './ui.jsx';

function useDebounced(value, ms) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Highlight({ text, query }) {
  const words = query.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return text;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'ig'));
  return parts.map((p, i) => (i % 2 === 1 ? <mark key={i} className="rounded bg-brand-100 px-0.5 text-brand-900">{p}</mark> : p));
}

/**
 * Search input with live autocomplete. `onSubmit(text)` runs a full search;
 * `onPick(suggestion)` opens a product directly.
 */
export function SearchBox({ value, onSubmit, onPick, category, autoFocus, size = 'lg', placeholder }) {
  const [text, setText] = useState(value || '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const inputRef = useRef(null);
  const listId = useId();
  const debounced = useDebounced(text.trim(), 140);

  useEffect(() => setText(value || ''), [value]);

  const { data, isFetching } = useQuery({
    queryKey: ['suggest', debounced, category],
    queryFn: ({ signal }) => api(`/products/suggest${toQuery({ q: debounced, category })}`, { signal }),
    enabled: debounced.length >= 1 && open,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const suggestions = debounced ? data?.suggestions || [] : [];

  // Keyboard shortcut: "/" or Ctrl+K focuses search.
  useEffect(() => {
    const onKey = (e) => {
      const tag = document.activeElement?.tagName;
      if ((e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const submit = () => {
    setOpen(false);
    onSubmit(text.trim());
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((a) => Math.min(a + 1, suggestions.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (open && active >= 0 && suggestions[active]) {
        setOpen(false);
        onPick(suggestions[active]);
      } else submit();
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <div className="relative">
        <Search className={clsx('pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400', size === 'lg' ? 'h-5 w-5' : 'h-4 w-4')} />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={open && suggestions.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          autoFocus={autoFocus}
          value={text}
          placeholder={placeholder || 'Search products… (press / to focus)'}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          className={clsx('input pr-20 [&::-webkit-search-cancel-button]:hidden', size === 'lg' ? 'h-12 rounded-xl pl-11 text-base' : 'h-10 pl-10')}
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {isFetching && <Spinner className="text-slate-400" />}
          {text && (
            <button type="button" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Clear search"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { setText(''); onSubmit(''); inputRef.current?.focus(); }}>
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
      {open && suggestions.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-40 mt-2 max-h-96 w-full overflow-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-pop">
          {suggestions.map((s, i) => (
            <li key={s.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => { setOpen(false); onPick(s); }}
                className={clsx('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm', i === active ? 'bg-slate-100' : 'hover:bg-slate-50')}
              >
                <CategoryBadge category={s.category} />
                <span className="min-w-0 flex-1 truncate text-slate-800"><Highlight text={s.name} query={debounced} /></span>
                <span className="tabular hidden shrink-0 text-xs text-slate-500 sm:inline">
                  {s.rate !== null ? `Rate ${priceDisplay(s.rate)}` : ''}
                </span>
                <span className={clsx('tabular w-24 shrink-0 text-right text-xs font-medium', s.dateUpdated ? 'text-slate-700' : 'text-slate-300')}>
                  {s.dateUpdated ? fmtDate(s.dateUpdated) : 'no date'}
                </span>
              </button>
            </li>
          ))}
          <li className="border-t border-slate-100 px-3 pb-1 pt-2 text-[11px] text-slate-400">
            Newest first · Enter to see all results · ↑↓ to choose · Esc to close
          </li>
        </ul>
      )}
    </div>
  );
}
