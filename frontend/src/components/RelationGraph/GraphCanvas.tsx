import { useEffect, useRef, useState } from 'react';
import { Graph } from '@antv/g6';
import { Alert } from 'antd';
import type { Entity, Relation } from '../../../../contracts/generated/types';
import {
  ENTITY_COLORS,
  ENTITY_SHAPES,
  EDGE_STYLES,
  RELATION_LABELS,
  ENTITY_TYPE_LABELS,
  LAYOUT_CONFIG,
  LARGE_GRAPH_CONFIG,
  LARGE_GRAPH_THRESHOLD,
  getNodeSizeTier,
  getNodeLayoutSize,
  BASE_NODE_SIZE,
} from './graphConfig';
import { useGraphStore } from '../../store/graphStore';
import { resolveComboOverlaps } from './comboLayout';

// ── Types ──────────────────────────────────────────────

interface GraphCanvasProps {
  entities: Entity[];
  relations: Relation[];
  timeFilteredEntityIds?: Set<string> | null;
  onNodeClick?: (entity: Entity) => void;
  onGraphReady?: (graph: Graph) => void;
}

// G6 v5 node/edge datum shapes (loose to work around G6's complex function-overload types)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type G6Datum = Record<string, any>;

function destroyGraphAfterPendingFrame(graph: Graph | null) {
  if (!graph) return;
  requestAnimationFrame(() => {
    try {
      graph.destroy();
    } catch { /* ignore */ }
  });
}

function safeGraphCall<T>(graph: Graph | null, fn: (g: Graph) => T): T | undefined {
  if (!graph || graph.destroyed) return undefined;
  try {
    const result = fn(graph);
    const maybePromise = result as { catch?: (onRejected: () => void) => T } | null | undefined;
    if (maybePromise && typeof maybePromise.catch === 'function') {
      return maybePromise.catch(() => undefined) as T;
    }
    return result;
  } catch {
    return undefined;
  }
}

// ── Cluster palette ────────────────────────────────────

/** Semi-transparent fills matching each entity type color. */
function comboFill(entityType: string): string {
  const hex = ENTITY_COLORS[entityType as keyof typeof ENTITY_COLORS] ?? '#1677ff';
  // Convert hex to rgba with low opacity
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, 0.08)`;
}

function comboStroke(entityType: string): string {
  const hex = ENTITY_COLORS[entityType as keyof typeof ENTITY_COLORS] ?? '#1677ff';
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, 0.35)`;
}

// ── Build graph data ───────────────────────────────────

const TYPE_ORDER: Record<string, number> = {
  account: 0, contact: 1, group: 2, link: 3,
  platform: 4, tool: 5, amount: 6, slang: 7,
};

// ── Internal helpers ───────────────────────────────────

function computeDegrees(entities: Entity[], relations: Relation[]): Map<string, number> {
  const deg = new Map<string, number>();
  for (const e of entities) deg.set(e.id, 0);
  for (const r of relations) {
    deg.set(r.sourceEntityId, (deg.get(r.sourceEntityId) ?? 0) + 1);
    deg.set(r.targetEntityId, (deg.get(r.targetEntityId) ?? 0) + 1);
  }
  return deg;
}

const TIER_MULT: Record<string, number> = { core: 1.3, normal: 1.0, edge: 0.8 };

function getNodePixelSize(
  tier: 'core' | 'normal' | 'edge',
  shape: string,
): number | [number, number] {
  const base = Math.round(BASE_NODE_SIZE * TIER_MULT[tier]);
  if (shape === 'rect') return [Math.round(base * 1.4), base];
  return base;
}

function getLabelOffset(tier: 'core' | 'normal' | 'edge'): number {
  const size = Math.round(BASE_NODE_SIZE * TIER_MULT[tier]);
  return -(size / 2 + 10);
}

function buildGraphData(
  entities: Entity[],
  relations: Relation[],
  clusterEnabled: boolean,
): { nodes: G6Datum[]; edges: G6Datum[]; combos?: G6Datum[] } {
  const degMap = computeDegrees(entities, relations);

  // ── Pre-layout ─────────────────────────────────────────
  // When clustered: grid by type so combos don't overlap.
  // When not clustered: circular ring (original behavior).
  const typeGroups = new Map<string, Entity[]>();
  for (const e of entities) {
    const arr = typeGroups.get(e.type);
    if (arr) arr.push(e);
    else typeGroups.set(e.type, [e]);
  }

  const typeCenters = new Map<string, { cx: number; cy: number }>();
  if (clusterEnabled) {
    const typeKeys = Array.from(typeGroups.keys()).sort(
      (a, b) => (TYPE_ORDER[a] ?? 99) - (TYPE_ORDER[b] ?? 99),
    );
    const COLS = Math.ceil(Math.sqrt(typeKeys.length));
    const COMBO_PAD = 24;
    const COMBO_GAP = 50;
    const NODE_R = 22;

    // Per-type combo content radius
    const comboRadius = new Map<string, number>();
    for (const [etype, ents] of typeGroups) {
      comboRadius.set(etype, Math.min(120, ents.length * 18));
    }

    // Dynamic column widths & row heights from actual combo sizes
    const colWidths: number[] = Array(COLS).fill(0);
    const rowHeights: number[] = [];
    typeKeys.forEach((etype, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      const r = comboRadius.get(etype) ?? 60;
      const cell = (r + NODE_R + COMBO_PAD) * 2 + COMBO_GAP;
      colWidths[col] = Math.max(colWidths[col], cell);
      while (rowHeights.length <= row) rowHeights.push(0);
      rowHeights[row] = Math.max(rowHeights[row], cell);
    });

    const totalW = colWidths.reduce((a, b) => a + b, 0);
    const totalH = rowHeights.reduce((a, b) => a + b, 0);

    // Cumulative starts for positioning
    const colStart: number[] = [0];
    for (let i = 0; i < colWidths.length; i++) colStart.push(colStart[i] + colWidths[i]);
    const rowStart: number[] = [0];
    for (let i = 0; i < rowHeights.length; i++) rowStart.push(rowStart[i] + rowHeights[i]);

    typeKeys.forEach((etype, idx) => {
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      typeCenters.set(etype, {
        cx: colStart[col] + colWidths[col] / 2 - totalW / 2,
        cy: rowStart[row] + rowHeights[row] / 2 - totalH / 2,
      });
    });
  }

  const preRadius = Math.max(180, entities.length * 28);
  const angleStep = (2 * Math.PI) / Math.max(1, entities.length);

  const nodes: G6Datum[] = entities.map((e, i) => {
    const degree = degMap.get(e.id) ?? 0;
    const tier = getNodeSizeTier(degree, e.confidence);
    const shape = ENTITY_SHAPES[e.type] ?? 'circle';

    let x: number;
    let y: number;
    if (clusterEnabled) {
      const tc = typeCenters.get(e.type) ?? { cx: 0, cy: 0 };
      const groupIdx = typeGroups.get(e.type)?.indexOf(e) ?? 0;
      const groupSize = typeGroups.get(e.type)?.length ?? 1;
      const groupRadius = Math.min(120, groupSize * 18);
      const groupAngle = (2 * Math.PI * groupIdx) / groupSize - Math.PI / 2;
      x = tc.cx + Math.cos(groupAngle) * groupRadius;
      y = tc.cy + Math.sin(groupAngle) * groupRadius;
    } else {
      const angle = angleStep * i - Math.PI / 2;
      x = Math.cos(angle) * preRadius;
      y = Math.sin(angle) * preRadius;
    }

    return {
      id: e.id,
      type: shape,
      data: {
        label: e.valueMasked,
        entityType: e.type,
        entity: e,
        tier,
        degree,
        confidence: e.confidence,
      },
      style: {
        x,
        y,
        fill: ENTITY_COLORS[e.type],
        size: getNodePixelSize(tier, shape),
        labelText: e.valueMasked,
        labelAutoHide: true,
        labelFill: '#333',
        labelFontSize: 11,
        labelOffsetY: getLabelOffset(tier),
        labelPlacement: 'top' as const,
      },
    };
  });

  const edges: G6Datum[] = relations.map((r) => {
    const s = EDGE_STYLES[r.relationType];
    return {
      id: r.id,
      source: r.sourceEntityId,
      target: r.targetEntityId,
      data: {
        label: RELATION_LABELS[r.relationType] ?? r.relationType,
        relationType: r.relationType,
      },
      style: {
        stroke: s.stroke,
        lineWidth: s.lineWidth,
        lineDash: s.lineDash,
        endArrow: s.endArrow,
        opacity: 0.6,
        labelText: '',
        labelFill: '#666',
        labelFontSize: 9,
      },
    };
  });

  let combos: G6Datum[] | undefined;
  const nodesWithCombo: G6Datum[] = nodes.map((n) => ({ ...n }));
  if (clusterEnabled) {
    // Group by entity type — each type gets its own combo with label
    const typeSet = new Set<string>();
    for (const n of nodesWithCombo) {
      const etype = n.data?.entityType as string ?? 'account';
      n.combo = `type-${etype}`;
      typeSet.add(etype);
    }
    combos = Array.from(typeSet)
      .sort((a, b) => (TYPE_ORDER[a] ?? 99) - (TYPE_ORDER[b] ?? 99))
      .map((etype) => ({
        id: `type-${etype}`,
        data: { label: ENTITY_TYPE_LABELS[etype as keyof typeof ENTITY_TYPE_LABELS] ?? etype },
        style: {
          fill: comboFill(etype),
          stroke: comboStroke(etype),
          strokeWidth: 1.5,
          radius: 10,
          padding: 24,
          labelText: ENTITY_TYPE_LABELS[etype as keyof typeof ENTITY_TYPE_LABELS] ?? etype,
          labelFill: ENTITY_COLORS[etype as keyof typeof ENTITY_COLORS] ?? '#1677ff',
          labelFontSize: 13,
          labelFontWeight: 600,
          labelPlacement: 'top' as const,
          labelPadding: [2, 10, 2, 10],
        },
      }));
  }

  return { nodes: nodesWithCombo, edges, combos };
}

function compute1Hop(
  focusedId: string,
  relations: Relation[],
): { neighborIds: Set<string>; relatedEdgeIds: Set<string> } {
  const neighborIds = new Set<string>([focusedId]);
  const relatedEdgeIds = new Set<string>();
  for (const r of relations) {
    if (r.sourceEntityId === focusedId) {
      neighborIds.add(r.targetEntityId);
      relatedEdgeIds.add(r.id);
    }
    if (r.targetEntityId === focusedId) {
      neighborIds.add(r.sourceEntityId);
      relatedEdgeIds.add(r.id);
    }
  }
  return { neighborIds, relatedEdgeIds };
}

function applyDimming(
  graph: Graph,
  entities: Entity[],
  relations: Relation[],
  focusedNodeId: string | null,
  typeFilter: string[],
  relationFilter: string[],
  timeFilteredEntityIds: Set<string> | null,
) {
  // Guard: graph may have been destroyed between an async render cycle and
  // this state-change call (route switch / re-render during effect cleanup).
  // setElementState on a destroyed instance triggers
  // "Cannot read properties of undefined (reading 'draw')" deep inside G6.
  if (graph.destroyed) return;

  const focused = focusedNodeId
    ? compute1Hop(focusedNodeId, relations)
    : { neighborIds: new Set<string>(), relatedEdgeIds: new Set<string>() };

  // Batch all state changes into a single setElementState call.
  // Individual calls per element cause N async draws that race with each other.
  const config: Record<string, string[]> = {};

  for (const e of entities) {
    const dim =
      (typeFilter.length > 0 && !typeFilter.includes(e.type)) ||
      (focusedNodeId !== null && !focused.neighborIds.has(e.id)) ||
      (timeFilteredEntityIds !== null && !timeFilteredEntityIds.has(e.id));
    config[e.id] = dim ? ['dimmed'] : [];
  }

  for (const r of relations) {
    const dim =
      (relationFilter.length > 0 && !relationFilter.includes(r.relationType)) ||
      (focusedNodeId !== null && !focused.relatedEdgeIds.has(r.id)) ||
      (timeFilteredEntityIds !== null && (!timeFilteredEntityIds.has(r.sourceEntityId) || !timeFilteredEntityIds.has(r.targetEntityId)));
    config[r.id] = dim ? ['dimmed'] : [];
  }

  safeGraphCall(graph, (g) => g.setElementState(config, false)); // false = no animation, instant state change
}

function syncPinnedLabels(graph: Graph, previousIds: string[], nextIds: string[]): string[] {
  const prev = new Set(previousIds);
  const next = new Set(nextIds);
  let changed = false;

  for (const id of prev) {
    if (!next.has(id)) {
      safeGraphCall(graph, (g) => g.updateNodeData([{ id, style: { labelAutoHide: true } }]));
      changed = true;
    }
  }

  for (const id of next) {
    if (!prev.has(id)) {
      safeGraphCall(graph, (g) => g.updateNodeData([{ id, style: { labelAutoHide: false, labelBackgroundFill: '#fff', labelBackgroundPadding: [2, 6, 2, 6], labelBackgroundRadius: 3 } }]));
      changed = true;
    }
  }

  if (changed) {
    safeGraphCall(graph, (g) => g.draw());
  }

  return [...nextIds];
}

// ── CSS-in-JS keyframes via style tag ──────────────────

let styleTag: HTMLStyleElement | null = null;
function ensurePulseKeyframes() {
  if (styleTag) return;
  styleTag = document.createElement('style');
  styleTag.textContent = `
@keyframes graph-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: scale(0.9) rotate(0deg); }
  40% { opacity: 1; transform: scale(1) rotate(180deg); }
}`;
  document.head.appendChild(styleTag);
}

// ── G6 graph options builder (returns plain object, typed loose) ──

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function buildGraphOptions(container: HTMLElement, nodes: G6Datum[], edges: G6Datum[], combos: G6Datum[] | undefined, isLarge: boolean): any {
  const baseLayout = isLarge ? LARGE_GRAPH_CONFIG : LAYOUT_CONFIG;

  // When combos present, skip d3-force entirely.
  // Node positions are pre-computed in buildGraphData (grid + circular).
  // No simulation needed → instant render.
  const layout = combos
    ? false
    : {
        ...baseLayout,
        collide: {
          radius: (nodeData: G6Datum) => {
            const tier = nodeData?.data?.tier ?? 'normal';
            return getNodeLayoutSize(tier);
          },
          strength: 1,
        },
      };
  return {
    container,
    data: { nodes, edges, combos },
    node: {
      state: {
        dimmed: { opacity: 0.15 },
        hover: {
          labelAutoHide: false,
          labelBackground: {
            fill: '#fff',
            padding: [2, 6, 2, 6],
            radius: 3,
          },
          stroke: '#1677ff',
          strokeWidth: 2,
          shadowBlur: 8,
          shadowColor: 'rgba(22,119,255,0.25)',
        },
      } as Record<string, unknown>,
      style: {
        labelBackground: {
          fill: 'transparent',
          padding: [0, 0, 0, 0],
          radius: 0,
        },
      },
    },
    edge: {
      type: 'cubic-horizontal',
      state: {
        dimmed: { opacity: 0.15 },
        hover: {
          opacity: 1,
          strokeWidth: 3,
          labelBackground: {
            fill: '#fff',
            padding: [1, 4, 1, 4],
            radius: 2,
          },
        },
      } as Record<string, unknown>,
    },
    combo: {
      type: 'rect' as const,
      style: {
        fill: 'rgba(255,99,132,0.06)',
        stroke: 'rgba(255,99,132,0.3)',
        strokeWidth: 1,
        radius: 12,
      },
    },
    layout,
    autoFit: 'view' as const,
    behaviors: ['zoom-canvas', 'drag-canvas', 'drag-element'],
    animation: true,
  };
}

// ── Component ──────────────────────────────────────────

export default function GraphCanvas({
  entities = [],
  relations = [],
  timeFilteredEntityIds = null,
  onNodeClick,
  onGraphReady,
}: GraphCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const internalGraphRef = useRef<Graph | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const focusedNodeIdRef = useRef<string | null>(null);
  const onNodeClickRef = useRef(onNodeClick);
  const isInitialMount = useRef(true);
  const prevPinnedRef = useRef<string[]>([]);
  onNodeClickRef.current = onNodeClick;
  const searchQuery = useGraphStore((s) => s.searchQuery);
  const selectedEntityId = useGraphStore((s) => s.selectedEntityId);
  const typeFilter = useGraphStore((s) => s.typeFilter);
  const relationFilter = useGraphStore((s) => s.relationFilter);
  const clusterEnabled = useGraphStore((s) => s.clusterEnabled);
  const pinnedEntityIds = useGraphStore((s) => s.pinnedEntityIds);
  const selectEntity = useGraphStore((s) => s.selectEntity);

  // Ensure pulse animation CSS
  useEffect(() => { ensurePulseKeyframes(); }, []);

  // ── G6 Lifecycle ───────────────────────────────────

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    let cancelled = false;
    let graphForCleanup: Graph | null = null;

    // Destroy previous instance
    const previousGraph = internalGraphRef.current;
    internalGraphRef.current = null;
    destroyGraphAfterPendingFrame(previousGraph);

    // Clear leftover canvas nodes (StrictMode double-fire or G6 destroy race)
    container.innerHTML = '';

    const initial = isInitialMount.current;
    if (initial) {
      setLoading(true);
    }
    setGraphError(null);

    const isLarge = entities.length > LARGE_GRAPH_THRESHOLD;
    const { nodes, edges, combos } = buildGraphData(entities, relations, clusterEnabled);

    (async () => {
      try {
        const opts = buildGraphOptions(container, nodes, edges, combos, isLarge);
        const graph = new Graph(opts);
        graphForCleanup = graph;

        // ── Event: node hover ──
        graph.on('node:pointerenter', (ev: unknown) => {
          if (cancelled) return;
          const targetId = (ev as { target?: { id?: string } })?.target?.id;
          if (!targetId) return;
          const cur = safeGraphCall(graph, (g) => g.getElementState(targetId));
          if (!cur) return;
          safeGraphCall(graph, (g) => g.setElementState(targetId, [...cur, 'hover']));
        });

        graph.on('node:pointerleave', (ev: unknown) => {
          if (cancelled) return;
          const targetId = (ev as { target?: { id?: string } })?.target?.id;
          if (!targetId) return;
          const cur = safeGraphCall(graph, (g) => g.getElementState(targetId));
          if (!cur) return;
          safeGraphCall(graph, (g) => g.setElementState(
            targetId,
            cur.filter((s: string) => s !== 'hover'),
          ));
        });

        // ── Event: edge hover ──
        graph.on('edge:pointerenter', (ev: unknown) => {
          if (cancelled) return;
          const targetId = (ev as { target?: { id?: string } })?.target?.id;
          if (!targetId) return;
          const edgeData = safeGraphCall(graph, (g) => g.getEdgeData(targetId));
          const label = String(edgeData?.data?.label ?? '');
          safeGraphCall(graph, (g) => g.updateEdgeData([{ id: targetId, style: { labelText: label } }]));
          const cur = safeGraphCall(graph, (g) => g.getElementState(targetId));
          if (!cur) return;
          safeGraphCall(graph, (g) => g.setElementState(targetId, [...cur, 'hover']));
        });

        graph.on('edge:pointerleave', (ev: unknown) => {
          if (cancelled) return;
          const targetId = (ev as { target?: { id?: string } })?.target?.id;
          if (!targetId) return;
          safeGraphCall(graph, (g) => g.updateEdgeData([{ id: targetId, style: { labelText: '' } }]));
          const cur = safeGraphCall(graph, (g) => g.getElementState(targetId));
          if (!cur) return;
          safeGraphCall(graph, (g) => g.setElementState(
            targetId,
            cur.filter((s: string) => s !== 'hover'),
          ));
        });

        // ── Event: node click → focus highlight ──
        graph.on('node:click', (ev: unknown) => {
          if (cancelled) return;
          const targetId = (ev as { target?: { id?: string } })?.target?.id;
          if (!targetId) return;

          const prev = focusedNodeIdRef.current;
          if (prev === targetId) {
            // Unfocus
            focusedNodeIdRef.current = null;
            applyDimming(graph, entities, relations, null, typeFilter, relationFilter, timeFilteredEntityIds);
            selectEntity(null);
          } else {
            // Focus
            focusedNodeIdRef.current = targetId;
            applyDimming(graph, entities, relations, targetId, typeFilter, relationFilter, timeFilteredEntityIds);

            // Focus camera – G6 v5 uses { duration } not { animation: { duration } }
            safeGraphCall(graph, (g) => g.focusElement(targetId, { duration: 500 }));

            const entity = entities.find((e) => e.id === targetId);
            if (entity) onNodeClickRef.current?.(entity);
            selectEntity(targetId);
          }
        });

        // ── Event: canvas click → unfocus ──
        graph.on('canvas:click', () => {
          if (cancelled) return;
          focusedNodeIdRef.current = null;
          applyDimming(graph, entities, relations, null, typeFilter, relationFilter, timeFilteredEntityIds);
          selectEntity(null);
        });

        // Show canvas immediately — G6 renders with pre-layout positions,
        // d3-force animates to final layout in the background.
        if (initial) {
          setLoading(false);
          isInitialMount.current = false;
        }

        await graph.render();
        if (cancelled) return;
        internalGraphRef.current = graph;

        // Resolve combo overlaps immediately (animated:false so positions are final).
        if (clusterEnabled && combos && combos.length > 1) {
          safeGraphCall(graph, (g) => resolveComboOverlaps(g, entities));
        }

        onGraphReady?.(graph);
        setGraphError(null);

        // Apply initial state missed while the graph ref is intentionally hidden
        // during render.
        const initialFocusedId = selectedEntityId ?? focusedNodeIdRef.current;
        if (initialFocusedId || typeFilter.length > 0 || relationFilter.length > 0 || timeFilteredEntityIds) {
          focusedNodeIdRef.current = initialFocusedId;
          applyDimming(graph, entities, relations, initialFocusedId, typeFilter, relationFilter, timeFilteredEntityIds);
          if (initialFocusedId) {
            safeGraphCall(graph, (g) => g.focusElement(initialFocusedId, { duration: 500 }));
          }
        }
        prevPinnedRef.current = pinnedEntityIds.length > 0
          ? syncPinnedLabels(graph, [], pinnedEntityIds)
          : [];
      } catch (err: unknown) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '图谱初始化失败';
        console.error('GraphCanvas init error:', err);
        setGraphError(msg);
        if (initial) {
          setLoading(false);
          isInitialMount.current = false;
        }
      }
    })();

    return () => {
      cancelled = true;
      const graph = internalGraphRef.current ?? graphForCleanup;
      internalGraphRef.current = null;
      destroyGraphAfterPendingFrame(graph);
    };
    // typeFilter, relationFilter excluded — handled by the filter effect below
    // on the live graph instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entities, relations, clusterEnabled]);

  // ── Filter & focus effects on live graph ───────────

  useEffect(() => {
    const graph = internalGraphRef.current;
    if (!graph || graph.destroyed) return;
    applyDimming(graph, entities, relations, focusedNodeIdRef.current, typeFilter, relationFilter, timeFilteredEntityIds);
  }, [typeFilter, relationFilter, entities, relations, timeFilteredEntityIds]);

  // ── Search response ────────────────────────────────

  const prevSearchRef = useRef(searchQuery);
  useEffect(() => {
    const graph = internalGraphRef.current;
    if (!graph) return;
    if (searchQuery === prevSearchRef.current) return;
    prevSearchRef.current = searchQuery;

    if (!searchQuery) return;

    const q = searchQuery.toLowerCase();
    const match = entities.find(
      (e) => e.valueMasked.toLowerCase().includes(q),
    );
    if (match) {
      safeGraphCall(graph, (g) => g.focusElement(match.id, { duration: 600 }));
      selectEntity(match.id);
    }
  }, [searchQuery, entities, selectEntity]);

  // ── Selected entity response ───────────────────────

  const dimmingCtxRef = useRef({ entities, relations, typeFilter, relationFilter, timeFilteredEntityIds });
  dimmingCtxRef.current = { entities, relations, typeFilter, relationFilter, timeFilteredEntityIds };

  useEffect(() => {
    const graph = internalGraphRef.current;
    if (!graph || graph.destroyed) return;

    const ctx = dimmingCtxRef.current;

    if (!selectedEntityId) {
      focusedNodeIdRef.current = null;
      applyDimming(graph, ctx.entities, ctx.relations, null, ctx.typeFilter, ctx.relationFilter, ctx.timeFilteredEntityIds);
      return;
    }

    if (selectedEntityId === focusedNodeIdRef.current) return;

    focusedNodeIdRef.current = selectedEntityId;
    applyDimming(graph, ctx.entities, ctx.relations, selectedEntityId, ctx.typeFilter, ctx.relationFilter, ctx.timeFilteredEntityIds);

    safeGraphCall(graph, (g) => g.focusElement(selectedEntityId, { duration: 500 }));
  }, [selectedEntityId]);

  // ── Pinned labels ──────────────────────────────────

  useEffect(() => {
    const graph = internalGraphRef.current;
    if (!graph || graph.destroyed) return;

    prevPinnedRef.current = syncPinnedLabels(graph, prevPinnedRef.current, pinnedEntityIds);
  }, [pinnedEntityIds]);

  // ── Render ─────────────────────────────────────────

  const empty = entities.length === 0;

  return (
    <div style={{ position: 'relative', width: '100%', minHeight: 500 }}>
      {/* Error */}
      {graphError && (
        <Alert
          type="warning"
          message="图谱渲染失败"
          description={graphError}
          showIcon
          style={{ marginBottom: 12 }}
        />
      )}

      {/* Empty */}
      {!graphError && empty && !loading && (
        <div
          style={{
            textAlign: 'center',
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 2,
          }}
        >
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none" style={{ marginBottom: 12, opacity: 0.2 }}>
            <circle cx="24" cy="24" r="20" stroke="#999" strokeWidth="1.5" strokeDasharray="4 3" />
            <circle cx="18" cy="18" r="5" stroke="#999" strokeWidth="1.5" />
            <circle cx="30" cy="30" r="4" stroke="#999" strokeWidth="1.5" />
            <circle cx="26" cy="16" r="3" stroke="#999" strokeWidth="1.5" />
            <line x1="22" y1="16" x2="27" y2="28" stroke="#999" strokeWidth="1" />
            <line x1="16" y1="22" x2="26" y2="29" stroke="#999" strokeWidth="1" />
          </svg>
          <div style={{ color: '#bbb', fontSize: 14 }}>暂无实体数据</div>
        </div>
      )}

      {/* Loading skeleton */}
      {!graphError && loading && (
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
            zIndex: 2,
          }}
        >
          <svg width="40" height="40" viewBox="0 0 40 40" style={{ animation: 'graph-pulse 1.4s ease-in-out infinite' }}>
            <circle cx="20" cy="20" r="16" fill="none" stroke="#1677ff" strokeWidth="2" strokeDasharray="80 20" strokeLinecap="round" />
          </svg>
          <span style={{ color: '#999', fontSize: 13 }}>图谱加载中...</span>
        </div>
      )}

      {/* Canvas — always visible, G6 renders into it immediately */}
      <div
        data-testid="relation-graph"
        ref={containerRef}
        style={{
          width: '100%',
          minHeight: 500,
          background: '#fafbfc',
          borderRadius: 6,
          border: '1px solid #e8e8e8',
        }}
      />

      {/* Large graph hint */}
      {!graphError && !loading && entities.length > LARGE_GRAPH_THRESHOLD && (
        <span
          style={{
            display: 'block',
            marginTop: 8,
            fontSize: 12,
            color: '#999',
            textAlign: 'center',
          }}
        >
          节点较多（{entities.length}），可拖拽/滚轮缩放查看细节
        </span>
      )}
    </div>
  );
}
