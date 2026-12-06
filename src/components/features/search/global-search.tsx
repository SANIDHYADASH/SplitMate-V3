'use client';

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BellRing,
  Contact,
  CornerDownLeft,
  FolderKanban,
  FolderPlus,
  HandCoins,
  KeyRound,
  LayoutDashboard,
  Loader2,
  PieChart,
  ReceiptText,
  Search,
  SearchX,
  Shapes,
  Target,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  normalizeSearchQuery,
  SEARCH_KIND_LABELS,
  SEARCH_KINDS,
  SEARCH_MIN_LENGTH,
  type SearchKind,
  type SearchResult,
} from '@/lib/search';
import { cn } from '@/lib/utils';
import { searchAction } from '@/server/actions/search';

const KIND_ICONS: Record<SearchKind, LucideIcon> = {
  workspace: FolderKanban,
  expense: ReceiptText,
  settlement: HandCoins,
  participant: Contact,
  category: Shapes,
  budget: Target,
};

type PageLink = { href: string; label: string; icon: LucideIcon; keywords: string };

const PAGES: PageLink[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, keywords: 'home overview balance' },
  { href: '/workspaces', label: 'Workspaces', icon: FolderKanban, keywords: 'groups' },
  { href: '/workspaces/new', label: 'New workspace', icon: FolderPlus, keywords: 'create add group' },
  { href: '/join', label: 'Join a workspace', icon: KeyRound, keywords: 'code invite' },
  { href: '/budgets', label: 'Budgets', icon: Target, keywords: 'limits planning' },
  { href: '/reports/overview', label: 'Reports', icon: PieChart, keywords: 'charts export pdf excel' },
  { href: '/notifications', label: 'Notifications', icon: BellRing, keywords: 'inbox alerts' },
  {
    href: '/settings/profile',
    label: 'Profile settings',
    icon: UserRound,
    keywords: 'account avatar currency time zone',
  },
  {
    href: '/settings/notifications',
    label: 'Notification settings',
    icon: BellRing,
    keywords: 'preferences alerts',
  },
];

const DEBOUNCE_MS = 200;
const NO_RESULTS: SearchResult[] = [];

const noopSubscribe = () => () => {};
function useIsMac(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.userAgent),
    () => false,
  );
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Ctrl/⌘ K (or "/") palette across workspaces, expenses, people, categories, budgets and pages. */
export function GlobalSearch() {
  const [open, setOpen] = useState(false);
  const isMac = useIsMac();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey) && !e.altKey) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="hidden h-9 w-56 items-center gap-2 rounded-xl border bg-muted/40 px-3 text-sm text-muted-foreground transition-colors outline-none hover:border-primary/30 hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring/50 md:flex lg:w-72"
        aria-label="Search"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search…</span>
        <kbd className="rounded-md border bg-background px-1.5 font-mono text-[11px] shadow-elev-1">
          {isMac ? '⌘' : 'Ctrl'} K
        </kbd>
      </button>
      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        aria-label="Search"
        onClick={() => setOpen(true)}
      >
        <Search className="size-4.5" />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="top-4 translate-y-0 gap-0 overflow-hidden p-0 sm:top-[12vh] sm:max-w-xl"
        >
          <DialogTitle className="sr-only">Search SplitMate</DialogTitle>
          <DialogDescription className="sr-only">
            Search workspaces, expenses, people, categories, budgets and pages.
          </DialogDescription>
          {open && <SearchPanel onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

type Option = { key: string; href: string; group: string; page?: PageLink; result?: SearchResult };

type Loaded = { query: string; items: SearchResult[] } | { query: string; error: string };

function SearchPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [active, setActive] = useState(0);
  const latest = useRef('');

  const q = normalizeSearchQuery(query);
  const searching = q.length >= SEARCH_MIN_LENGTH;

  useEffect(() => {
    latest.current = q;
    if (q.length < SEARCH_MIN_LENGTH) return;
    const timer = window.setTimeout(() => {
      searchAction(q)
        .then((res) => {
          if (latest.current !== q) return;
          setLoaded(res.ok ? { query: q, items: res.data } : { query: q, error: res.error });
        })
        .catch(() => {
          if (latest.current === q) setLoaded({ query: q, error: 'Search failed. Check your connection.' });
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [q]);

  const current = loaded && loaded.query === q ? loaded : null;
  const loading = searching && !current;
  const results = current && 'items' in current ? current.items : NO_RESULTS;
  const error = current && 'error' in current ? current.error : null;

  const options = useMemo<Option[]>(() => {
    const needle = q.toLowerCase();
    const pages = PAGES.filter(
      (p) => !needle || p.label.toLowerCase().includes(needle) || p.keywords.includes(needle),
    ).slice(0, needle ? 3 : PAGES.length);
    const list: Option[] = [];
    for (const kind of SEARCH_KINDS) {
      for (const r of results.filter((x) => x.kind === kind)) {
        list.push({ key: `${r.kind}:${r.id}`, href: r.href, group: SEARCH_KIND_LABELS[kind], result: r });
      }
    }
    for (const p of pages) list.push({ key: `page:${p.href}`, href: p.href, group: 'Go to', page: p });
    return list;
  }, [q, results]);

  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
  const optionId = (i: number) => `${listId}-option-${i}`;

  useEffect(() => {
    document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- optionId only depends on listId
  }, [activeIndex, listId]);

  const go = (option: Option | undefined) => {
    if (!option) return;
    onClose();
    router.push(option.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!options.length) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + options.length) % options.length);
    } else if (e.key === 'Home' && options.length) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End' && options.length) {
      e.preventDefault();
      setActive(options.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      go(options[activeIndex]);
    }
  };

  return (
    <div className="flex max-h-[min(36rem,calc(100dvh-2rem))] flex-col">
      <div className="flex items-center gap-2.5 border-b px-4">
        {loading ? (
          <Loader2 className="size-4.5 shrink-0 animate-spin text-primary" aria-hidden />
        ) : (
          <Search className="size-4.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          maxLength={100}
          placeholder="Search expenses, people, workspaces…"
          className="h-13 min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground"
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={options.length ? optionId(activeIndex) : undefined}
          aria-label="Search"
          enterKeyHint="go"
        />
        <kbd className="hidden rounded-md border px-1.5 font-mono text-[11px] text-muted-foreground sm:inline">
          Esc
        </kbd>
        <Button variant="ghost" size="sm" className="sm:hidden" onClick={onClose}>
          Cancel
        </Button>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto p-2">
        {error && <p className="px-3 py-6 text-center text-sm text-destructive">{error}</p>}
        {searching && current && !error && results.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-3 py-8 text-center">
            <SearchX className="size-8 text-muted-foreground/60" aria-hidden />
            <p className="text-sm font-medium">No matches for “{q}”</p>
            <p className="text-xs text-muted-foreground">
              Try a shorter word, a person’s name or a category.
            </p>
          </div>
        )}
        {!searching && query.trim().length > 0 && (
          <p className="px-3 pt-2 pb-1 text-xs text-muted-foreground">
            Type at least 2 characters to search.
          </p>
        )}
        <ul id={listId} role="listbox" aria-label="Search results">
          {options.map((option, i) => {
            const heading = options[i - 1]?.group !== option.group ? option.group : null;
            const selected = i === activeIndex;
            const Icon = option.result ? KIND_ICONS[option.result.kind] : option.page!.icon;
            return (
              <li key={option.key} role="presentation">
                {heading && (
                  <p role="presentation" className="eyebrow px-3 pt-3 pb-1.5 text-muted-foreground">
                    {heading}
                  </p>
                )}
                <div
                  id={optionId(i)}
                  role="option"
                  aria-selected={selected}
                  onMouseMove={() => !selected && setActive(i)}
                  onClick={() => go(option)}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm',
                    selected && 'bg-primary/8 text-foreground dark:bg-primary/15',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground',
                      selected && 'bg-linear-to-br from-primary to-chart-5 text-white',
                    )}
                    aria-hidden
                  >
                    <Icon className="size-4" />
                  </span>
                  {option.result ? (
                    <ResultText result={option.result} />
                  ) : (
                    <span className="min-w-0 flex-1 truncate font-medium">{option.page!.label}</span>
                  )}
                  {selected ? (
                    <CornerDownLeft className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  ) : (
                    option.page && (
                      <ArrowRight className="size-3.5 shrink-0 text-muted-foreground/50" aria-hidden />
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="hidden items-center gap-4 border-t bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground sm:flex">
        <span>
          <kbd className="font-mono">↑↓</kbd> to move
        </span>
        <span>
          <kbd className="font-mono">Enter</kbd> to open
        </span>
        <span className="ml-auto">Only items from your workspaces are shown</span>
      </div>
    </div>
  );
}

function ResultText({ result }: { result: SearchResult }) {
  const meta = [result.workspaceName, result.subtitle, result.date].filter(Boolean).join(' · ');
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{result.title}</span>
        {meta && <span className="block truncate text-xs text-muted-foreground">{meta}</span>}
      </span>
      {result.amount && <span className="shrink-0 text-sm font-semibold tabular-nums">{result.amount}</span>}
    </>
  );
}
