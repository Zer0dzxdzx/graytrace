import { useEffect, useRef } from 'react';
import { Graph } from '@antv/g6';
import { useGraphStore } from '../../store/graphStore';

// ── Types ──────────────────────────────────────────────

interface UseGraphInteractionsOptions {
  /** Called when Ctrl+F is pressed — parent should focus the search input */
  onFocusSearch?: () => void;
}

// ── Hook ───────────────────────────────────────────────

export function useGraphInteractions(
  graph: Graph | null,
  options?: UseGraphInteractionsOptions,
) {
  const { onFocusSearch } = options ?? {};
  const onFocusSearchRef = useRef(onFocusSearch);
  onFocusSearchRef.current = onFocusSearch;

  const selectEntity = useGraphStore((s) => s.selectEntity);
  const clearFilters = useGraphStore((s) => s.clearFilters);

  // ── 1. Keyboard shortcuts ────────────────────────────

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && e.key === 'f') {
        e.preventDefault();
        onFocusSearchRef.current?.();
        return;
      }

      if (e.key === 'Escape') {
        selectEntity(null);
        clearFilters();
        return;
      }

      if (!graph) return;

      if (ctrl && e.key === '0') {
        e.preventDefault();
        try { graph.fitView(); } catch { /* G6 may throw if not ready */ }
        return;
      }

      if (ctrl && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        try { graph.zoomTo(graph.getZoom() * 1.2); } catch { /* ignore */ }
        return;
      }

      if (ctrl && e.key === '-') {
        e.preventDefault();
        try { graph.zoomTo(graph.getZoom() * 0.8); } catch { /* ignore */ }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [graph, selectEntity, clearFilters]);
}
