import { describe, it, expect, vi } from 'vitest';
import { render, act } from '@testing-library/react';
import GraphCanvas from './GraphCanvas';
import type { Entity, Relation } from '../../../../contracts/generated/types';

// ── G6 mock ────────────────────────────────────────────

let capturedHandlers: Record<string, ((ev: unknown) => void)[]> = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let lastGraphOptions: any = null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let lastGraphInstance: any = null;

function createMockGraph() {
  capturedHandlers = {};
  const inst: Record<string, ReturnType<typeof vi.fn> | boolean> = {
    render: vi.fn().mockResolvedValue(undefined),
    destroy: vi.fn(),
    destroyed: false,
    on: vi.fn((event: string, handler: unknown) => {
      if (!capturedHandlers[event]) capturedHandlers[event] = [];
      capturedHandlers[event].push(handler as (ev: unknown) => void);
    }),
    setElementState: vi.fn(),
    getElementState: vi.fn().mockReturnValue([]),
    getEdgeData: vi.fn().mockReturnValue({ data: { label: '' } }),
    updateEdgeData: vi.fn(),
    updateNodeData: vi.fn(),
    focusElement: vi.fn(),
    addComboData: vi.fn(),
    removeComboData: vi.fn(),
    getNodeData: vi.fn().mockReturnValue(null),
    draw: vi.fn(),
    setPlugins: vi.fn(),
  };
  return inst;
}

vi.mock('@antv/g6', () => ({
  Graph: vi.fn().mockImplementation((opts: unknown) => {
    lastGraphOptions = opts;
    const g = createMockGraph();
    lastGraphInstance = g;
    return g;
  }),
}));

// Mock the store
const mockStoreState = {
  searchQuery: '',
  selectedEntityId: null as string | null,
  typeFilter: [] as string[],
  relationFilter: [] as string[],
  clusterEnabled: true,
  pinnedEntityIds: [] as string[],
  setSearchQuery: vi.fn(),
  selectEntity: vi.fn(),
  toggleTypeFilter: vi.fn(),
  toggleRelationFilter: vi.fn(),
  clearFilters: vi.fn(),
  toggleCluster: vi.fn(),
  resetGraphStore: vi.fn(),
  togglePin: vi.fn(),
};

vi.mock('../../store/graphStore', () => ({
  useGraphStore: vi.fn((selector: (s: typeof mockStoreState) => unknown) => {
    return selector(mockStoreState);
  }),
}));

// ── Test data ──────────────────────────────────────────

const mockEntities: Entity[] = [
  { id: 'e-1', type: 'account', valueMasked: 'wx_****abc', confidence: 0.92, evidenceIds: ['ev-1'] },
  { id: 'e-2', type: 'slang', valueMasked: '纯C源', confidence: 0.88, evidenceIds: ['ev-1'] },
  { id: 'e-3', type: 'link', valueMasked: 'bit.ly/***', confidence: 0.75, evidenceIds: [] },
];

const mockRelations: Relation[] = [
  { id: 'r-1', sourceEntityId: 'e-1', targetEntityId: 'e-2', relationType: 'lures_to', confidence: 0.9, evidenceIds: [] },
  { id: 'r-2', sourceEntityId: 'e-2', targetEntityId: 'e-3', relationType: 'uses_tool', confidence: 0.7, evidenceIds: [] },
];

// ── Tests ──────────────────────────────────────────────

describe('GraphCanvas', () => {
  // ── Empty ──

  it('renders placeholder when entities empty', async () => {
    const { container } = render(
      <GraphCanvas entities={[]} relations={[]} />,
    );
    // Loading is initially true; wait for async G6 init to resolve
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(container.textContent).toContain('暂无实体数据');
  });

  // ── Normal ──

  it('renders canvas container when entities provided', () => {
    const { container } = render(
      <GraphCanvas entities={mockEntities} relations={[]} />,
    );
    const canvas = container.querySelector('[data-testid="relation-graph"]');
    expect(canvas).toBeInTheDocument();
  });

  it('creates Graph instance with correct node count', () => {
    render(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    expect(lastGraphOptions).toBeDefined();
    expect(lastGraphOptions.data.nodes).toHaveLength(3);
    expect(lastGraphOptions.data.edges).toHaveLength(2);
  });

  // ── Large graph ──

  it('uses large graph layout config when >50 nodes', () => {
    mockStoreState.clusterEnabled = false;
    const big = Array.from({ length: 60 }, (_, i) => ({
      id: `e-${i}`,
      type: 'account' as const,
      valueMasked: `entity_${i}`,
      confidence: 0.5,
      evidenceIds: [],
    }));
    render(<GraphCanvas entities={big} relations={[]} />);
    // Large graph uses gravity param from LARGE_GRAPH_CONFIG
    expect(lastGraphOptions.layout?.gravity).toBeDefined();
    mockStoreState.clusterEnabled = true;
  });

  // ── G6 init failure ──

  it('shows error alert on G6 init failure', async () => {
    // Override the mock to throw for this test only
    const { Graph: G } = await import('@antv/g6');
    (vi.mocked(G) as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('G6 init failed');
    });

    const { container } = render(
      <GraphCanvas entities={mockEntities} relations={[]} />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    expect(container.textContent).toContain('图谱渲染失败');
  });

  // ── Loading state ──

  it('dismisses loading skeleton immediately (canvas shows instantly)', async () => {
    const { container } = render(
      <GraphCanvas entities={mockEntities} relations={[]} />,
    );
    // Loading is dismissed synchronously after graph creation —
    // canvas container is always visible.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.textContent).not.toContain('图谱加载中...');
  });

  // ── onGraphReady callback ──

  it('calls onGraphReady with graph instance after init', async () => {
    const onGraphReady = vi.fn();
    render(
      <GraphCanvas
        entities={mockEntities}
        relations={[]}
        onGraphReady={onGraphReady}
      />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    expect(onGraphReady).toHaveBeenCalledTimes(1);
  });

  // ── Node click → onNodeClick callback ──

  it('calls onNodeClick when node is clicked', async () => {
    const onNodeClick = vi.fn();
    render(
      <GraphCanvas
        entities={mockEntities}
        relations={mockRelations}
        onNodeClick={onNodeClick}
      />,
    );

    // Wait for async graph init to complete
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    const nodeClickHandlers = capturedHandlers['node:click'];
    expect(nodeClickHandlers).toBeDefined();

    act(() => {
      nodeClickHandlers[0]({ target: { id: 'e-1' } });
    });

    expect(onNodeClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'e-1' }),
    );
  });

  // ── Node shapes & colors applied in data ──

  it('applies entity shapes and colors in graph data', () => {
    render(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    const nodes: Array<{ id: string; type: string; style: { fill: string } }> = lastGraphOptions.data.nodes;
    const account = nodes.find((n: { id: string }) => n.id === 'e-1');
    const slang = nodes.find((n: { id: string }) => n.id === 'e-2');
    const link = nodes.find((n: { id: string }) => n.id === 'e-3');

    expect(account?.type).toBe('circle');
    expect(account?.style.fill).toBe('#1677ff');
    expect(slang?.type).toBe('diamond');
    expect(link?.type).toBe('hexagon');
  });

  // ── Edge styles applied in data ──

  it('applies edge styles from EDGE_STYLES config', () => {
    render(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    const edges: Array<{ id: string; style: { stroke: string; endArrow?: boolean } }> = lastGraphOptions.data.edges;
    const lures = edges.find((e: { id: string }) => e.id === 'r-1');

    expect(lures?.style.stroke).toBe('#f5222d');
    expect(lures?.style.endArrow).toBe(true);
  });

  // ── Deselect clears dimming ──

  it('clears dimming when selectedEntityId transitions to null', async () => {
    // Render with entity selected first
    mockStoreState.selectedEntityId = 'e-1';
    const { rerender } = render(
      <GraphCanvas entities={mockEntities} relations={mockRelations} />,
    );

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    const setStateMock = lastGraphInstance.setElementState as ReturnType<typeof vi.fn>;
    setStateMock.mockClear();

    // Deselect
    mockStoreState.selectedEntityId = null;
    act(() => {
      rerender(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    });

    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    // Batch call: setElementState(config, false) — config maps each entity/relation to its state array
    const batchCall = setStateMock.mock.calls.find(
      (call) => typeof call[0] === 'object' && !Array.isArray(call[0]),
    );
    expect(batchCall).toBeDefined();
    const config = batchCall![0] as Record<string, string[]>;
    // All entity dimming should be cleared (state = [])
    const clearEntries = Object.entries(config).filter(
      ([, state]) => Array.isArray(state) && state.length === 0,
    );
    expect(clearEntries.length).toBeGreaterThanOrEqual(mockEntities.length);
    // Second arg should be false (no animation)
    expect(batchCall![1]).toBe(false);
  });
});

// ── Type-based clustering tests ─────────────────────────

describe('type-based clustering', () => {
  it('no combos when clusterEnabled is false', () => {
    mockStoreState.clusterEnabled = false;
    render(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    expect(lastGraphOptions.data.combos).toBeUndefined();
  });

  it('adds type combo to each node when clusterEnabled is true', async () => {
    mockStoreState.clusterEnabled = true;

    render(<GraphCanvas entities={mockEntities} relations={mockRelations} />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
    });

    const nodes: Array<{ id: string; combo?: string }> = lastGraphOptions.data.nodes;
    expect(nodes[0].combo).toBe('type-account');
    expect(nodes[1].combo).toBe('type-slang');
    expect(nodes[2].combo).toBe('type-link');

    const combos: Array<{ id: string; style: { labelText: string } }> = lastGraphOptions.data.combos;
    expect(combos).toHaveLength(3);
    const labels = combos.map((c) => c.style.labelText);
    expect(labels).toContain('账号');
    expect(labels).toContain('黑话');
    expect(labels).toContain('链接');

    mockStoreState.clusterEnabled = true;
  });
});
