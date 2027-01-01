import { beforeEach, describe, expect, it } from 'vitest';
import { act, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { AnalysisRunResult } from '../../api/analyze';
import { useAnalysisStore } from '../../store/analysisStore';
import { useGraphStore } from '../../store/graphStore';
import { NOTHING, SAMPLE } from './fixtures';
import { findingText, pickedId, usePick, type PickKind } from './usePick';
import { RULE_NOTE } from '../../utils/report';

beforeEach(() => useGraphStore.getState().resetGraphStore());

/** 选中一项，返回原文条要显示的东西 */
function pick(kind: PickKind, id: string, data: AnalysisRunResult = SAMPLE) {
  const { result } = renderHook(() => usePick(data));
  act(() => result.current.pick(kind, id));
  const view = result.current.view!;
  const { container } = render(<MemoryRouter>{view.why}</MemoryRouter>);
  return { result, view, why: container.textContent! };
}

describe('usePick', () => {
  it('starts with the most serious finding, without opening the sheet', () => {
    const { result } = renderHook(() => usePick(SAMPLE));
    expect(result.current.view).toMatchObject({ kind: 'finding', id: 'rf-2' });
    expect(result.current.open).toBe(false);
  });

  it('starts with the first message when there is no finding, and with nothing when there is no message', () => {
    expect(renderHook(() => usePick({ ...SAMPLE, riskFindings: [] })).result.current.view).toMatchObject({ kind: 'source', id: '1' });
    expect(renderHook(() => usePick(NOTHING)).result.current.view).toBeNull();
  });

  it('describes an entity by name, type, level and confidence', () => {
    const { why } = pick('entity', 'e-1');
    expect(why).toContain('wx_****abc，账号，高危，92%。');
    expect(why).toContain('wx_****abc 引流至 福利群，90%；wx_****abc 使用工具 群控软件，70%。');
  });

  it('says why an account is worth watching, but not for a fully masked one or for a group', () => {
    expect(pick('entity', 'e-1').why).toContain('70%。同一个账号在别的材料里再出现，多半是同一伙人在用。');
    for (const id of ['e-5', 'e-2']) expect(pick('entity', id).why).not.toContain('再出现');
  });

  it('keeps an amount and its unit together in the sentence and the reason', () => {
    const money = { id: 'e-9', type: 'amount' as const, valueMasked: '80000 元', confidence: 0.8, evidenceIds: ['ev-1'] };
    expect(pick('entity', 'e-9', { ...SAMPLE, entities: [money], relations: [] }).why).toContain('80000\u00a0元，金额，');
  });

  it('shows every message an entity comes from, with the entity marked', () => {
    const { view } = pick('entity', 'e-2');
    expect(view.quotes.map((quote) => [quote.label, quote.text])).toEqual([
      ['材料 1', '加微信 wx_****abc 进福利群，用群控软件。'],
      ['材料 3', '**** 也在福利群里。'],
    ]);
    expect(view.quotes[0].marks).toEqual(['福利群']);
    expect([...view.numbers]).toEqual([1, 3]);
    expect([...view.entityIds]).toEqual(['e-2']);
  });

  it.each([[[]], [['unknown-ev']]])('has no quote for an entity with evidence %j', (evidenceIds) => {
    const { view } = pick('entity', 'e-1', { ...SAMPLE, entities: [{ ...SAMPLE.entities[0], evidenceIds }] });
    expect(view.quotes).toEqual([]);
  });

  it('links an entity to its place in the report', () => {
    pick('entity', 'e-1');
    expect(screen.getByRole('link', { name: '在报告中查看' })).toHaveAttribute('href', '/report/rpt-1#entity-e-1');
  });

  it('has no report link without a report', () => {
    pick('entity', 'e-1', { ...SAMPLE, report: null });
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('keeps the picked entity in the store, and only the entity', () => {
    const { result } = pick('entity', 'e-1');
    expect(useGraphStore.getState().selectedEntityId).toBe('e-1');
    act(() => result.current.pick('relation', 'r-1'));
    expect(useGraphStore.getState().selectedEntityId).toBeNull();
  });

  it('explains a relation that points to an entity missing from the list', () => {
    const { why } = pick('entity', 'ghost', { ...SAMPLE, relations: [{ ...SAMPLE.relations[0], targetEntityId: 'ghost' }] });
    expect(why).toContain('实体列表里没有');
  });

  it('marks both ends of a relation in the original sentence', () => {
    const { view, why } = pick('relation', 'r-1');
    expect(why).toBe('wx_****abc 引流至 福利群，90%。');
    expect(view.quotes[0].marks).toEqual(['wx_****abc', '福利群']);
    expect([...view.entityIds]).toEqual(['e-1', 'e-2']);
  });

  it('shows the report text that cites the same evidence as the finding', () => {
    expect(findingText(SAMPLE, SAMPLE.riskFindings[1])).toBe('这条材料把人引到福利群。');
    expect(pick('finding', 'rf-2').why).toBe('诈骗引流，高危，80%。这条材料把人引到福利群。');
    expect(findingText({ ...SAMPLE, report: null }, SAMPLE.riskFindings[1])).toBe('');
  });

  it('takes the sentence about the finding, not the overview of a large batch, which cites everything', () => {
    const sections = [
      { heading: '风险摘要', body: '3 条材料里有 2 条判出风险。', evidenceIds: ['ev-1', 'ev-2', 'ev-3'] },
      { heading: '情报 ri-1 明细', body: '判为诈骗引流，高危，相关原文有「加微信」。', evidenceIds: ['ev-1'] },
      { heading: '情报 ri-2 明细', body: '判为其他，中危，相关原文有「纯C源」。', evidenceIds: ['ev-2'] },
      { heading: '情报 ri-3 明细', body: '没有判出风险。', evidenceIds: ['ev-3'] },
    ];
    const batch = { ...SAMPLE, report: { ...SAMPLE.report!, sections } };
    expect(SAMPLE.riskFindings.map((finding) => findingText(batch, finding))).toEqual(['相关原文有「纯C源」。', '相关原文有「加微信」。']);
  });

  it('does not repeat a report sentence that only counts entities', () => {
    const template = { ...SAMPLE, report: { ...SAMPLE.report!, sections: [{ heading: '风险摘要', body: '共发现 5 个实体、2 个风险点。', evidenceIds: ['ev-1'] }] } };
    expect(findingText(template, SAMPLE.riskFindings[1])).toBe('');
    expect(pick('finding', 'rf-2', template).why).toBe('诈骗引流，高危，80%。');
  });

  it('drops the verdict and the closing note from a sentence written by rules, since both are shown elsewhere', () => {
    const body = `判为诈骗引流，高危，相关原文有「先加我」。先查这个账号。${RULE_NOTE}`;
    const ruled = { ...SAMPLE, report: { ...SAMPLE.report!, sections: [{ heading: '风险摘要', body, evidenceIds: ['ev-1'] }] } };
    expect(pick('finding', 'rf-2', ruled).why).toBe('诈骗引流，高危，80%。相关原文有「先加我」。先查这个账号。');
  });

  it('gives the time each message was sent when the imported texts are still around', () => {
    act(() => useAnalysisStore.getState().setResult(
      SAMPLE.cleanIntels.map((item, i) => ({ content: item.cleanTextMasked, sourceType: 'simulated', createdAt: `2025-01-0${i + 1}T08:00:00Z` })),
      SAMPLE,
    ));
    expect(pick('source', '2').view.quotes[0].time).toBe('2025-01-02T08:00:00.000Z');
    act(() => useAnalysisStore.getState().clear());
    expect(pick('source', '2').view.quotes[0].time).toBeUndefined();
  });

  it('shows a message that has no evidence and no finding', () => {
    const { view, why } = pick('source', '2', { ...SAMPLE, evidenceItems: [], riskFindings: [] });
    expect(view.quotes).toEqual([{ key: 'ci-2', label: '材料 2', text: '看纯C源资料。', marks: [] }]);
    expect(why).toBe('没有风险结论引用这条材料。');
  });

  it('circles all entities of a report section without opening the sheet', () => {
    const { result } = renderHook(() => usePick(SAMPLE));
    act(() => result.current.showSection('section-001'));
    expect([...result.current.view!.entityIds]).toEqual(['e-1', 'e-2', 'e-3']);
    expect(result.current.open).toBe(false);
  });

  it('opens on a pick, closes without losing it, and goes back to the default when cleared', () => {
    const { result } = pick('entity', 'e-1');
    expect(result.current.open).toBe(true);
    act(() => result.current.close());
    expect(result.current.open).toBe(false);
    expect(pickedId(result.current.view, 'entity')).toBe('e-1');
    act(() => result.current.clear());
    expect(pickedId(result.current.view, 'entity')).toBeNull();
    expect(pickedId(result.current.view, 'finding')).toBe('rf-2');
  });
});
