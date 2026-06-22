import { describe, it, expect, vi } from 'vitest';
import { resolveComboOverlaps } from './comboLayout';
import type { Entity } from '../../../../contracts/generated/types';

// ── Helpers ────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockGraph(nodePositions: Map<string, { x: number; y: number }>): any {
  return {
    getNodeData: vi.fn((id: string) => {
      const p = nodePositions.get(id);
      if (!p) return null;
      return { style: { x: p.x, y: p.y } };
    }),
    updateNodeData: vi.fn(),
    draw: vi.fn(),
  };
}

function ent(id: string, type: string): Entity {
  return {
    id,
    type: type as Entity['type'],
    valueMasked: id,
    confidence: 0.8,
    evidenceIds: [],
  };
}

// ── Tests ──────────────────────────────────────────────

describe('resolveComboOverlaps', () => {
  it('no-ops for empty entities', () => {
    const g = mockGraph(new Map());
    resolveComboOverlaps(g, []);
    expect(g.draw).not.toHaveBeenCalled();
  });

  it('no-ops for single combo type', () => {
    const entities = [ent('a', 'account'), ent('b', 'account')];
    const pos = new Map([
      ['a', { x: 0, y: 0 }],
      ['b', { x: 50, y: 0 }],
    ]);
    const g = mockGraph(pos);
    resolveComboOverlaps(g, entities);
    expect(g.updateNodeData).not.toHaveBeenCalled();
  });

  it('pushes overlapping combos apart', () => {
    const entities = [
      ent('a1', 'account'),
      ent('a2', 'account'),
      ent('b1', 'slang'),
      ent('b2', 'slang'),
    ];

    // Positioned so combos overlap heavily
    const pos = new Map([
      ['a1', { x: 0, y: 0 }],
      ['a2', { x: 30, y: 0 }],
      ['b1', { x: 25, y: 0 }],
      ['b2', { x: 55, y: 0 }],
    ]);

    const g = mockGraph(pos);
    resolveComboOverlaps(g, entities);

    expect(g.updateNodeData).toHaveBeenCalled();
    expect(g.draw).toHaveBeenCalled();

    const updates: Array<{ id: string; style: { x: number; y: number } }> =
      g.updateNodeData.mock.calls[0][0];

    const a1 = updates.find((u) => u.id === 'a1')!;
    const b1 = updates.find((u) => u.id === 'b1')!;

    // account combo should move left, slang combo should move right
    expect(a1.style.x).toBeLessThan(pos.get('a1')!.x);
    expect(b1.style.x).toBeGreaterThan(pos.get('b1')!.x);
  });

  it('no-ops when combos already well-separated', () => {
    const entities = [ent('a1', 'account'), ent('b1', 'slang')];
    const pos = new Map([
      ['a1', { x: -300, y: 0 }],
      ['b1', { x: 300, y: 0 }],
    ]);
    const g = mockGraph(pos);
    resolveComboOverlaps(g, entities);
    expect(g.updateNodeData).not.toHaveBeenCalled();
  });

  it('handles missing node positions gracefully', () => {
    const entities = [ent('a1', 'account'), ent('ghost', 'slang')];
    const pos = new Map([['a1', { x: 0, y: 0 }]]);
    const g = mockGraph(pos);
    expect(() => resolveComboOverlaps(g, entities)).not.toThrow();
  });

  it('separates multiple combos so centers diverge', () => {
    const types = ['account', 'slang', 'link', 'tool'];
    const entities: Entity[] = [];
    const pos = new Map<string, { x: number; y: number }>();

    for (const t of types) {
      for (let i = 0; i < 3; i++) {
        const id = `${t}-${i}`;
        entities.push(ent(id, t));
        pos.set(id, { x: (Math.random() - 0.5) * 30, y: (Math.random() - 0.5) * 30 });
      }
    }

    const g = mockGraph(pos);
    resolveComboOverlaps(g, entities);

    expect(g.updateNodeData).toHaveBeenCalled();

    // Build updated positions
    const updates: Array<{ id: string; style: { x: number; y: number } }> =
      g.updateNodeData.mock.calls[0][0];
    const updated = new Map(pos);
    for (const u of updates) {
      updated.set(u.id, { x: u.style.x, y: u.style.y });
    }

    // Compute combo centers after resolution
    const centers = new Map<string, { x: number; y: number }>();
    for (const t of types) {
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < 3; i++) {
        const p = updated.get(`${t}-${i}`);
        if (p) { sx += p.x; sy += p.y; n++; }
      }
      if (n > 0) centers.set(t, { x: sx / n, y: sy / n });
    }

    // Verify centers diverged from origin cluster
    const typeList = Array.from(centers.values());
    let totalSpread = 0;
    for (let i = 0; i < typeList.length; i++) {
      for (let j = i + 1; j < typeList.length; j++) {
        totalSpread += Math.sqrt(
          (typeList[i].x - typeList[j].x) ** 2 +
          (typeList[i].y - typeList[j].y) ** 2,
        );
      }
    }
    // After resolution, average pairwise distance should be > 50
    const avgDist = totalSpread / ((typeList.length * (typeList.length - 1)) / 2);
    expect(avgDist).toBeGreaterThan(50);
  });

  it('preserves relative node positions within each combo', () => {
    const entities = [
      ent('a1', 'account'),
      ent('a2', 'account'),
      ent('b1', 'slang'),
      ent('b2', 'slang'),
    ];

    const pos = new Map([
      ['a1', { x: 0, y: 0 }],
      ['a2', { x: 50, y: 10 }],
      ['b1', { x: 30, y: 0 }],
      ['b2', { x: 70, y: 10 }],
    ]);

    const g = mockGraph(pos);
    resolveComboOverlaps(g, entities);

    const updates: Array<{ id: string; style: { x: number; y: number } }> =
      g.updateNodeData.mock.calls[0][0];
    const updated = new Map(pos);
    for (const u of updates) updated.set(u.id, { x: u.style.x, y: u.style.y });

    // Within each combo, relative offsets should be preserved
    const a1 = updated.get('a1')!;
    const a2 = updated.get('a2')!;
    const b1 = updated.get('b1')!;
    const b2 = updated.get('b2')!;

    // a2 relative to a1 should be roughly (50, 10)
    expect(Math.abs(a2.x - a1.x - 50)).toBeLessThan(1);
    expect(Math.abs(a2.y - a1.y - 10)).toBeLessThan(1);
    // b2 relative to b1 should be roughly (40, 10)
    expect(Math.abs(b2.x - b1.x - 40)).toBeLessThan(1);
    expect(Math.abs(b2.y - b1.y - 10)).toBeLessThan(1);
  });
});
