import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CornerDownLeft, Search, X } from "lucide-react";
import type { NavKey } from "../layout/AppShell.tsx";

interface PaletteSearchResult {
  type: string;
  id: number;
  title: string;
  subtitle: string;
  route: string;
}

interface CommandItem {
  key: string;
  label: string;
  subtitle: string;
  group: "Navigation" | "Search Results";
  onSelect: () => void;
}

export const CommandPalette: React.FC<{
  open: boolean;
  onClose: () => void;
  navItems: Array<{ key: NavKey; label: string }>;
  onNavigate: (nav: NavKey, employeeId?: number) => void;
  apiFetch: <T>(url: string) => Promise<T>;
}> = ({ open, onClose, navItems, onNavigate, apiFetch }) => {
  const [query, setQuery] = useState("");
  const [remoteResults, setRemoteResults] = useState<PaletteSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previouslyFocusedRef.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setRemoteResults([]);
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      previouslyFocusedRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setRemoteResults([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      apiFetch<{ results: PaletteSearchResult[] }>(
        `/api/dashboard/search?q=${encodeURIComponent(trimmed)}`
      )
        .then((d) => {
          if (!cancelled) setRemoteResults(d.results || []);
        })
        .catch(() => {
          if (!cancelled) setRemoteResults([]);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, apiFetch]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const navCommands: CommandItem[] = navItems
      .filter((n) => !q || n.label.toLowerCase().includes(q) || n.key.toLowerCase().includes(q))
      .map((n) => ({
        key: `nav-${n.key}`,
        label: n.label,
        subtitle: `Jump to ${n.label}`,
        group: "Navigation",
        onSelect: () => {
          onNavigate(n.key);
          onClose();
        },
      }));

    const searchCommands: CommandItem[] = remoteResults.map((r) => ({
      key: `res-${r.type}-${r.id}`,
      label: r.title,
      subtitle: `${r.type} · ${r.subtitle}`,
      group: "Search Results",
      onSelect: () => {
        if (r.route.startsWith("/employees/")) {
          onNavigate("employees", Number(r.route.split("/")[2]));
        } else if (r.route === "/organization") {
          onNavigate("organization");
        } else if (r.route === "/announcements") {
          onNavigate("announcements");
        } else {
          onNavigate("overview");
        }
        onClose();
      },
    }));

    return [...navCommands, ...searchCommands];
  }, [navItems, remoteResults, query, onNavigate, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((idx) => (items.length > 0 ? (idx + 1) % items.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((idx) => (items.length > 0 ? (idx - 1 + items.length) % items.length : 0));
      } else if (e.key === "Enter" && items[activeIndex]) {
        e.preventDefault();
        items[activeIndex].onSelect();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, items, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/50 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl bg-surface border border-border-subtle rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-border-subtle flex items-center gap-2.5 bg-stone-50/70">
          <Search className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, employees, or departments..."
            className="flex-1 text-sm bg-transparent text-ink placeholder:text-gray-400 focus:outline-none"
            aria-label="Search pages and people"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-ink hover:bg-gray-200/60"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-80 overflow-y-auto p-2" role="listbox" aria-label="Results">
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-ink-muted">
              {loading ? "Searching..." : `No results found for "${query}".`}
            </div>
          ) : (
            items.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.onSelect}
                  className={`w-full text-left px-3 py-2.5 rounded-lg flex items-center justify-between gap-3 transition-colors ${
                    selected ? "bg-orange-50 text-ink" : "text-ink hover:bg-gray-50"
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{item.label}</p>
                    <p className="text-xs text-ink-muted truncate">{item.subtitle}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-ink-muted">
                      {item.group === "Navigation" ? "Page" : "Result"}
                    </span>
                    {selected ? (
                      <CornerDownLeft className="w-4 h-4 text-primary" aria-hidden="true" />
                    ) : (
                      <ArrowRight className="w-4 h-4 text-gray-300" aria-hidden="true" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-border-subtle bg-gray-50 flex items-center justify-between text-xs text-ink-muted">
          <span>Use arrow keys to move, Enter to open, Esc to close</span>
          {loading && <span>Searching...</span>}
        </div>
      </div>
    </div>
  );
};
