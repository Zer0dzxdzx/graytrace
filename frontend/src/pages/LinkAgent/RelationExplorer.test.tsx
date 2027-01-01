import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { SAMPLE } from '../../components/RelationGraph/fixtures';
import { buildModel, type MapData } from '../../components/RelationGraph/model';
import type { PickView } from '../../components/RelationGraph/usePick';
import RelationExplorer from './RelationExplorer';

const onPick = vi.fn();
const viewOf = (kind: PickView['kind'], id: string): PickView => ({ kind, id, quotes: [], why: null, numbers: new Set(), entityIds: new Set() });

function show(data: MapData = SAMPLE, view: PickView | null = null) {
  return render(<RelationExplorer model={buildModel(data)} view={view} onPick={onPick} />);
}
const names = () => screen.getAllByRole('row').slice(1).map((row) => within(row).getByRole('button').getAttribute('aria-label'));

describe('RelationExplorer', () => {
  it('keeps relations visible when one endpoint entity is missing', () => {
    show({
      cleanIntels: [],
      evidenceItems: [],
      riskFindings: [],
      entities: [{ id: 'entity-1', type: 'account', valueMasked: 'wx_****lead', confidence: 0.92, evidenceIds: [] }],
      relations: [{ id: 'relation-1', sourceEntityId: 'entity-1', targetEntityId: 'missing-target', relationType: 'lures_to', confidence: 0.86, evidenceIds: [] }],
    });

    expect(screen.getByText('1 种关系，1 条连接')).toBeInTheDocument();
    expect(screen.getByText('wx_****lead')).toBeInTheDocument();
    expect(screen.getByText('missing-target')).toBeInTheDocument();
    expect(screen.getByText('缺失')).toBeInTheDocument();
    expect(screen.queryByText(/暂无关系数据/)).not.toBeInTheDocument();
    expect(screen.queryByText('无匹配关系')).not.toBeInTheDocument();
  });

  it('says which message binds each relation, and picks a relation when its row is clicked', () => {
    show();
    const row = screen.getAllByRole<HTMLTableRowElement>('row')[3];
    expect(within(row).getByRole('cell', { name: '材料 3' })).toBeInTheDocument();
    // 全打码的值带上类型才认得出，类型也不用再写第二遍
    expect(row.cells[0]).toHaveTextContent(/^联系方式 \*{4}$/);
    fireEvent.click(within(row).getByRole('button', { name: '联系方式 **** 引流至 福利群' }));
    expect(onPick).toHaveBeenCalledWith('relation', 'r-3');
  });

  it('marks the picked relation', () => {
    show(SAMPLE, viewOf('relation', 'r-2'));
    expect(screen.getByRole('button', { pressed: true, name: /使用工具/ })).toHaveAccessibleName('wx_****abc 使用工具 群控软件');
  });

  it('filters by relation type and by name, says so when nothing is left, and can clear the filters', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: '使用工具 1' }));
    expect(names()).toEqual(['wx_****abc 使用工具 群控软件']);
    fireEvent.change(screen.getByLabelText('搜索关系'), { target: { value: '福利' } });
    expect(screen.getByText('无匹配关系')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }));
    expect(names()).toHaveLength(3);
  });

  it('can show only the relations of the picked entity', () => {
    show(SAMPLE, viewOf('entity', 'e-5'));
    fireEvent.click(screen.getByRole('button', { name: '只看「联系方式 ****」的 1 条关系' }));
    expect(names()).toEqual(['联系方式 **** 引流至 福利群']);
    fireEvent.click(screen.getByRole('button', { name: '看全部关系' }));
    expect(names()).toHaveLength(3);
  });

  it('shows the first ten relations until asked for all', () => {
    show({ ...SAMPLE, relations: Array.from({ length: 14 }, (_, i) => ({ ...SAMPLE.relations[0], id: `r-${i}` })) });
    expect(names()).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: '显示全部 14 条' }));
    expect(names()).toHaveLength(14);
  });

  it('says why there are no relations', () => {
    show({ ...SAMPLE, relations: [] });
    expect(screen.getByText(/暂无关系数据/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
