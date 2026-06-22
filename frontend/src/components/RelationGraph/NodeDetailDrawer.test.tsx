import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import NodeDetailDrawer from './NodeDetailDrawer';
import type { Entity, EvidenceItem } from '../../../../contracts/generated/types';

// ── Mock store ──────────────────────────────────────────

const mockSelectEntity = vi.fn();
const mockTogglePin = vi.fn();
const mockPinnedEntityIds: string[] = [];

vi.mock('../../store/graphStore', () => ({
  useGraphStore: vi.fn((selector?: (s: Record<string, unknown>) => unknown) => {
    const state = {
      selectEntity: mockSelectEntity,
      togglePin: mockTogglePin,
      pinnedEntityIds: mockPinnedEntityIds,
    };
    return selector ? selector(state) : state;
  }),
}));

// ── Test data ───────────────────────────────────────────

const mockEntity: Entity = {
  id: 'e-1',
  type: 'account',
  valueMasked: 'wx_****abc',
  confidence: 0.92,
  evidenceIds: ['ev-1', 'ev-2'],
};

const mockEvidenceMap = new Map<string, EvidenceItem>([
  ['ev-1', {
    id: 'ev-1',
    sourceIntelId: 'ri-1',
    quoteMasked: '加微信 wx_****abc 联系',
    evidenceType: 'source_quote',
    createdAt: '2025-01-01T00:00:00Z',
  }],
  ['ev-2', {
    id: 'ev-2',
    sourceIntelId: 'ri-2',
    quoteMasked: '确认账号活跃',
    evidenceType: 'source_quote',
    createdAt: '2025-01-02T00:00:00Z',
  }],
]);

function renderDrawer(props: Partial<{
  entity: Entity | null;
  evidenceMap: Map<string, EvidenceItem>;
  reportId: string;
  open: boolean;
  onClose: () => void;
}> = {}) {
  return render(
    <MemoryRouter>
      <NodeDetailDrawer
        entity={mockEntity}
        evidenceMap={mockEvidenceMap}
        open={true}
        onClose={vi.fn()}
        {...props}
      />
    </MemoryRouter>,
  );
}

// ── Tests ───────────────────────────────────────────────

describe('NodeDetailDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders entity details when open', () => {
    renderDrawer();

    // Ant Design Drawer renders into document.body
    expect(document.body.textContent).toContain('wx_****abc');
    expect(document.body.textContent).toContain('账号');
    expect(document.body.textContent).toContain('92%');
    expect(document.body.textContent).toContain('e-1');
  });

  it('renders feature signal label for supported entity types', () => {
    renderDrawer();

    expect(document.body.textContent).toContain('标识特征');
    expect(document.body.textContent).toContain('账号模式');
    expect(screen.getByLabelText('标识特征：账号模式，账号前缀/格式特征（标识特征覆盖·账号模式，如 wx_/tg_/6228...），可用于识别复用资产。')).toBeInTheDocument();
  });

  it('renders evidence items', () => {
    renderDrawer();

    expect(document.body.textContent).toContain('加微信 wx_****abc 联系');
    expect(document.body.textContent).toContain('确认账号活跃');
    expect(document.body.textContent).toContain('时间:');
  });

  it('shows "无关联证据" when entity has no evidence', () => {
    renderDrawer({
      entity: { ...mockEntity, evidenceIds: [] },
      evidenceMap: new Map(),
    });

    expect(document.body.textContent).toContain('无关联证据');
  });

  it('renders "在对抗方案中查看" link when reportId provided', () => {
    renderDrawer({ reportId: 'report-test-1' });

    expect(document.body.textContent).toContain('在对抗方案中查看');
  });

  it('renders "在对抗方案中查看" link with entity anchor', () => {
    renderDrawer({ reportId: 'report-test-1' });

    const link = document.body.querySelector('a[href*="#entity-e-1"]');
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href')).toContain('/report/report-test-1#entity-e-1');
  });

  it('does not render "在对抗方案中查看" when reportId missing', () => {
    renderDrawer();

    expect(document.body.textContent).not.toContain('在对抗方案中查看');
  });

  it('calls selectEntity when "聚焦此节点" clicked', () => {
    renderDrawer();

    const focusBtn = Array.from(document.body.querySelectorAll('button')).find(
      (btn) => btn.textContent?.includes('聚焦此节点'),
    );
    expect(focusBtn).toBeTruthy();
    fireEvent.click(focusBtn!);

    expect(mockSelectEntity).toHaveBeenCalledWith('e-1');
  });

  it('toggles pin label switch via store', () => {
    renderDrawer();

    const pinSwitch = document.body.querySelector('.ant-switch');
    expect(pinSwitch).toBeTruthy();
    fireEvent.click(pinSwitch!);

    expect(mockTogglePin).toHaveBeenCalledWith('e-1');
  });

  it('shows no drawer content when closed', () => {
    renderDrawer({ open: false });

    // Drawer content not in body when closed
    expect(document.body.textContent).not.toContain('wx_****abc');
  });

  it('calls onClose when close button clicked', () => {
    const onClose = vi.fn();
    renderDrawer({ onClose });

    const closeBtn = document.body.querySelector('.ant-drawer-close');
    if (closeBtn) {
      fireEvent.click(closeBtn);
    }
    expect(onClose).toHaveBeenCalled();
  });

  it('shows "无关联证据" for unknown evidence IDs', () => {
    renderDrawer({
      entity: { ...mockEntity, evidenceIds: ['unknown-ev'] },
    });

    expect(document.body.textContent).toContain('无关联证据');
  });
});
