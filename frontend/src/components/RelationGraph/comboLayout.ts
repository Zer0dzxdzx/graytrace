import type { Graph } from '@antv/g6';
import type { Entity } from '../../../../contracts/generated/types';

// ── Types ──────────────────────────────────────────────

interface ComboBox {
  type: string;
  nodeIds: string[];
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}

interface NodePos {
  x: number;
  y: number;
}

// ── Constants ──────────────────────────────────────────

/** Padding around nodes inside combo box (must match G6 combo style.padding). */
const COMBO_PADDING = 24;
/** Approximate node radius for bounding box calculation. */
const NODE_APPROX_RADIUS = 22;
/** Minimum gap between combo boxes after resolution. */
const MIN_GAP = 40;
/** Max iterations for overlap resolution. */
const MAX_ITERS = 100;

// ── Public API ─────────────────────────────────────────

/**
 * Resolve overlaps between type-based combo boxes after d3-force layout.
 *
 * G6 v5's d3-force only handles node-level collisions, not combo-level.
 * This function reads post-layout node positions, computes combo bounding
 * boxes, iteratively pushes overlapping combos apart, and spreads them
 * evenly across the canvas. It then updates node positions and redraws.
 */
export function resolveComboOverlaps(graph: Graph, entities: Entity[]): void {
  // Group entities by type
  const typeGroups = new Map<string, string[]>();
  for (const e of entities) {
    const arr = typeGroups.get(e.type);
    if (arr) arr.push(e.id);
    else typeGroups.set(e.type, [e.id]);
  }

  if (typeGroups.size <= 1) return;

  // Read current positions from graph
  const nodePos = readNodePositions(graph, entities);
  if (nodePos.size === 0) return;

  // Compute combo bounding boxes
  const boxes = buildComboBoxes(typeGroups, nodePos);
  if (boxes.length <= 1) return;

  // Iteratively resolve overlaps & spread evenly
  const translations = resolveOverlaps(boxes);
  if (translations.size === 0) return;

  // Apply to graph
  applyTranslations(graph, boxes, nodePos, translations);
}

// ── Internal helpers ───────────────────────────────────

function readNodePositions(
  graph: Graph,
  entities: Entity[],
): Map<string, NodePos> {
  const pos = new Map<string, NodePos>();
  for (const e of entities) {
    try {
      const data = graph.getNodeData(e.id);
      const x = data?.style?.x as number | undefined;
      const y = data?.style?.y as number | undefined;
      if (typeof x === 'number' && typeof y === 'number') {
        pos.set(e.id, { x, y });
      }
    } catch {
      /* node may not exist in graph yet */
    }
  }
  return pos;
}

function buildComboBoxes(
  typeGroups: Map<string, string[]>,
  nodePos: Map<string, NodePos>,
): ComboBox[] {
  const boxes: ComboBox[] = [];

  for (const [type, nodeIds] of typeGroups) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let count = 0;

    for (const nid of nodeIds) {
      const p = nodePos.get(nid);
      if (!p) continue;
      count++;
      minX = Math.min(minX, p.x - NODE_APPROX_RADIUS);
      maxX = Math.max(maxX, p.x + NODE_APPROX_RADIUS);
      minY = Math.min(minY, p.y - NODE_APPROX_RADIUS);
      maxY = Math.max(maxY, p.y + NODE_APPROX_RADIUS);
    }

    if (count === 0) continue;

    boxes.push({
      type,
      nodeIds,
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      halfW: (maxX - minX) / 2 + COMBO_PADDING,
      halfH: (maxY - minY) / 2 + COMBO_PADDING,
    });
  }

  return boxes;
}

/**
 * Iteratively push overlapping combos apart.
 * Returns accumulated translation per combo type.
 */
function resolveOverlaps(
  boxes: ComboBox[],
): Map<string, { dx: number; dy: number }> {
  const trans = new Map<string, { dx: number; dy: number }>();
  for (const b of boxes) trans.set(b.type, { dx: 0, dy: 0 });

  for (let iter = 0; iter < MAX_ITERS; iter++) {
    let maxOverlap = 0;
    const forces = new Map<string, { fx: number; fy: number }>();
    for (const b of boxes) forces.set(b.type, { fx: 0, fy: 0 });

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const ta = trans.get(a.type)!;
        const tb = trans.get(b.type)!;

        const ax = a.cx + ta.dx;
        const ay = a.cy + ta.dy;
        const bx = b.cx + tb.dx;
        const by = b.cy + tb.dy;

        // Overlap on each axis
        const overlapX = a.halfW + b.halfW + MIN_GAP - Math.abs(ax - bx);
        const overlapY = a.halfH + b.halfH + MIN_GAP - Math.abs(ay - by);

        if (overlapX > 0 && overlapY > 0) {
          const overlap = Math.max(overlapX, overlapY);
          maxOverlap = Math.max(maxOverlap, overlap);

          const dx = bx - ax;
          const dy = by - ay;
          const dist = Math.sqrt(dx * dx + dy * dy) || 1;

          const push = overlap * 0.5;
          const fa = forces.get(a.type)!;
          const fb = forces.get(b.type)!;
          fa.fx -= (dx / dist) * push;
          fa.fy -= (dy / dist) * push;
          fb.fx += (dx / dist) * push;
          fb.fy += (dy / dist) * push;
        }
      }
    }

    if (maxOverlap < 0.5) break;

    // Apply forces with damping
    const damping = 0.3;
    for (const b of boxes) {
      const f = forces.get(b.type)!;
      const t = trans.get(b.type)!;
      t.dx += f.fx * damping;
      t.dy += f.fy * damping;
    }
  }

  // Filter out negligible translations
  const result = new Map<string, { dx: number; dy: number }>();
  for (const [type, t] of trans) {
    if (Math.abs(t.dx) > 0.5 || Math.abs(t.dy) > 0.5) {
      result.set(type, t);
    }
  }
  return result;
}

function applyTranslations(
  graph: Graph,
  boxes: ComboBox[],
  nodePos: Map<string, NodePos>,
  translations: Map<string, { dx: number; dy: number }>,
): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updates: Array<{ id: string; style: Record<string, any> }> = [];

  for (const b of boxes) {
    const t = translations.get(b.type);
    if (!t) continue;

    for (const nid of b.nodeIds) {
      const p = nodePos.get(nid);
      if (!p) continue;
      updates.push({
        id: nid,
        style: { x: p.x + t.dx, y: p.y + t.dy },
      });
    }
  }

  if (updates.length > 0) {
    graph.updateNodeData(updates);
    graph.draw();
  }
}
