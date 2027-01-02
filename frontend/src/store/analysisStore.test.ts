import { beforeEach, expect, it, vi } from 'vitest';
import { forgetAll, snapshotOf } from '../case/fixtures';
import { useAnalysisStore } from './analysisStore';

const KEY = 'p2i-analysis';
const store = () => useAnalysisStore.getState();
const stored = () => JSON.parse(sessionStorage.getItem(KEY)!).state;
const DRAFT = {
  title: '诈骗引流，内部学习群',
  snapshot: snapshotOf([{ text: '加 wx_****abc' }]),
  problem: '最多存 50 个案件，先删几个',
};
const ORIGINALS = { texts: ['加 wx_demo_abc'] };

beforeEach(() => {
  forgetAll();
  sessionStorage.clear();
});

it('remembers the case being worked on and the raw text of this tab', () => {
  store().caseCreated('c1', ORIGINALS);
  expect(stored()).toMatchObject({
    currentCaseId: 'c1',
    draft: null,
    originals: { caseId: 'c1', texts: ['加 wx_demo_abc'] },
  });
});

it('keeps an unsaved result as a draft, and hands everything over once it is saved', () => {
  store().keepDraft(DRAFT, ORIGINALS);
  expect(store().currentCaseId).toBe('draft');
  expect(stored().draft).toEqual(DRAFT);
  store().draftSaved(DRAFT, 'c9');
  expect(store()).toMatchObject({
    currentCaseId: 'c9',
    draft: null,
    originals: { caseId: 'c9', texts: ['加 wx_demo_abc'] },
  });
});

it('leaves a newer result alone when an older draft is saved at last', () => {
  const newer = { ...DRAFT, title: '后来的一批' };
  store().keepDraft(DRAFT, ORIGINALS);
  store().keepDraft(newer, { texts: ['后来的原文'] });
  store().draftSaved(DRAFT, 'c9');
  expect(store()).toMatchObject({
    currentCaseId: 'draft',
    draft: newer,
    originals: { caseId: 'draft', texts: ['后来的原文'] },
  });
});

it('stays with the case that was opened while the draft was being saved', () => {
  store().keepDraft(DRAFT, ORIGINALS);
  store().openCase('c5');
  store().draftSaved(DRAFT, 'c9');
  expect(store()).toMatchObject({ currentCaseId: 'c5', draft: null, originals: { caseId: 'c9' } });
});

it('keeps a picture in memory only', () => {
  const picture = { url: 'blob:x', width: 10, height: 20, boxes: [null] };
  store().caseCreated('c1', { ...ORIGINALS, picture });
  expect(store().originals?.picture).toEqual(picture);
  expect(stored().originals).toEqual({ caseId: 'c1', texts: ['加 wx_demo_abc'] });
});

it('forgets a case only when it is the current one', () => {
  store().caseCreated('c1', ORIGINALS);
  store().forgetCase('c2');
  expect(store().currentCaseId).toBe('c1');
  store().forgetCase('c1');
  expect(store()).toMatchObject({ currentCaseId: null, originals: null });
});

it.each(['not json', '{}', '{"state":null,"version":1}', '{"state":{"x":1},"version":0}'])(
  'starts empty when the stored value is %s',
  async (value) => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    sessionStorage.setItem(KEY, value);
    await useAnalysisStore.persist.rehydrate();
    expect(store()).toMatchObject({ currentCaseId: null, draft: null, originals: null });
  },
);

it('still works when the tab has no room left', () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  store().caseCreated('c1', ORIGINALS);
  setItem.mockRestore();
  expect(store().currentCaseId).toBe('c1');
});
