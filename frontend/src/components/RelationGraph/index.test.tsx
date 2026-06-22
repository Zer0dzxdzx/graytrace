import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import RelationGraph from './index';
import type { Entity, EvidenceItem } from '../../../../contracts/generated/types';

// ── Mock sub-components ─────────────────────────────────

const mockGraphCanvas = vi.fn();
const mockGraphToolbar = vi.fn();
const mockNodeDetailDrawer = vi.fn();

vi.mock('./GraphCanvas', () => ({
  default: (props: Record<string, unknown>) => {
    mockGraphCanvas(props);
    return <div data-testid="graph-canvas" />;
  },
}));

vi.mock('./GraphToolbar', () => ({
  default: (props: Record<string, unknown>) => {
    mockGraphToolbar(props);
    return <div data-testid="graph-toolbar" />;
  },
}));

vi.mock('./GraphLegend', () => ({
  default: () => <div data-testid="graph-legend" />,
}));

vi.mock('./NodeDetailDrawer', () => ({
  default: (props: Record<string, unknown>) => {
    mockNodeDetailDrawer(props);
    const entity = props.entity as Entity | null;
    return props.open ? <div data-testid="drawer">{String(entity?.valueMasked ?? '')}</div> : null;
  },
}));

vi.mock('./useGraphInteractions', () => ({
  useGraphInteractions: vi.fn(),
}));

vi.mock('../../store/graphStore', () => ({
  useGraphStore: vi.fn((selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      selectedEntityId: null,
      timeRange: null,
    };
    return selector ? selector(state) : state;
  }),
}));

// ── Test data ───────────────────────────────────────────

const mockEntities: Entity[] = [
  { id: 'e-1', type: 'account' as const, valueMasked: 'wx_****abc', confidence: 0.92, evidenceIds: ['ev-1'] },
  { id: 'e-2', type: 'slang' as const, valueMasked: '纯C源', confidence: 0.88, evidenceIds: ['ev-1'] },
];

const mockEvidenceItems: EvidenceItem[] = [
  { id: 'ev-1', sourceIntelId: 'ri-1', quoteMasked: '加微信 wx_****abc 看纯C源资料', evidenceType: 'source_quote' as const, createdAt: '2025-01-01T00:00:00Z' },
];

// ── Tests ───────────────────────────────────────────────

describe('RelationGraph (orchestration container)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders all sub-components', () => {
    const { container } = render(
      <RelationGraph entities={mockEntities} relations={[]} evidenceItems={[]} />,
    );

    expect(container.querySelector('[data-testid="graph-toolbar"]')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="graph-canvas"]')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="graph-legend"]')).toBeInTheDocument();
  });

  it('passes entities, relations, and filter sets to GraphCanvas', () => {
    render(
      <RelationGraph
        entities={mockEntities}
        relations={[]}
        evidenceItems={mockEvidenceItems}
        reportId="rpt-1"
      />,
    );

    expect(mockGraphCanvas).toHaveBeenCalledWith(
      expect.objectContaining({
        entities: mockEntities,
        relations: [],
        timeFilteredEntityIds: null,
        onNodeClick: expect.any(Function),
        onGraphReady: expect.any(Function),
      }),
    );
  });

  it('passes node/edge counts to GraphToolbar', () => {
    render(
      <RelationGraph entities={mockEntities} relations={[]} evidenceItems={[]} />,
    );

    expect(mockGraphToolbar).toHaveBeenCalledWith(
      expect.objectContaining({
        entities: mockEntities,
        nodeCount: 2,
        edgeCount: 0,
      }),
    );
  });

  it('opens drawer with entity details on node click', () => {
    const { container } = render(
      <RelationGraph entities={mockEntities} relations={[]} evidenceItems={mockEvidenceItems} />,
    );

    // Simulate node click via GraphCanvas callback
    const onNodeClick = mockGraphCanvas.mock.calls[0][0].onNodeClick;
    act(() => {
      onNodeClick(mockEntities[0]);
    });

    // Drawer should be rendered with entity details
    expect(container.querySelector('[data-testid="drawer"]')).toBeInTheDocument();
    expect(container.textContent).toContain('wx_****abc');
  });

  it('passes reportId to render the defense artifact link when provided', () => {
    render(
      <MemoryRouter>
        <RelationGraph
          entities={mockEntities}
          relations={[]}
          evidenceItems={mockEvidenceItems}
          reportId="report-test-1"
        />
      </MemoryRouter>,
    );

    // Open drawer
    const onNodeClick = mockGraphCanvas.mock.calls[0][0].onNodeClick;
    act(() => {
      onNodeClick(mockEntities[0]);
    });

    // reportId is passed to NodeDetailDrawer
    expect(mockNodeDetailDrawer).toHaveBeenCalledWith(
      expect.objectContaining({
        reportId: 'report-test-1',
        open: true,
      }),
    );
  });

  it('closes drawer when onClose is called', () => {
    render(
      <RelationGraph entities={mockEntities} relations={[]} evidenceItems={[]} />,
    );

    // Open drawer first
    const onNodeClick = mockGraphCanvas.mock.calls[0][0].onNodeClick;
    act(() => {
      onNodeClick(mockEntities[0]);
    });
    expect(mockNodeDetailDrawer).toHaveBeenCalledWith(
      expect.objectContaining({ open: true }),
    );

    // Close drawer
    const onClose = mockNodeDetailDrawer.mock.calls.at(-1)?.[0]?.onClose;
    act(() => {
      onClose();
    });

    expect(mockNodeDetailDrawer).toHaveBeenCalledWith(
      expect.objectContaining({ open: false }),
    );
  });

  it('renders without error when entities is empty', () => {
    const { container } = render(
      <RelationGraph entities={[]} relations={[]} evidenceItems={[]} />,
    );

    // Sub-components still render (GraphCanvas handles empty state internally)
    expect(container.querySelector('[data-testid="graph-toolbar"]')).toBeInTheDocument();
    expect(container.querySelector('[data-testid="graph-canvas"]')).toBeInTheDocument();
  });
});
