import type { StoreApi } from 'zustand/vanilla';
import type { AnalysisCase, FalseAlarmReason } from '../api/cases';
import { DRAFT_ID } from '../routes';
import type { CaseDraft } from '../store/analysisStore';
import { decisionFor, decisionOn, type Decision, type Target } from './changes';
import type { CaseStep } from './edits';
import { createCaseSync, type CaseState } from './sync';
import { fitTitle } from './title';
import type { Verdict } from './types';
import { VERDICT_WORDS } from './words';

/** 返回 false 表示没有照做：已结案、是草稿、没有变化，或者不合规则 */
export interface CaseActions {
  judge: (messageId: string, verdict: Verdict, reason?: FalseAlarmReason) => boolean;
  removeEntity: (entityId: string) => boolean;
  restoreEntity: (entityId: string) => boolean;
  close: () => boolean;
  reopen: () => boolean;
  rename: (title: string) => boolean;
}

export interface CaseSession extends CaseActions {
  store: StoreApi<CaseState>;
  /** 从服务器读一遍。已经有内容时先照旧显示 */
  load: () => void;
  /** 退回最近一步，返回退的是哪一步 */
  undo: () => CaseStep | undefined;
  /** 没存上的那些再做一遍 */
  retry: () => void;
  hideToast: () => void;
}

/** 一个案件在浏览器里的状态，和能对它做的事。fixed 见 createCaseSync。 */
function createCaseSession(caseId: string, fixed?: AnalysisCase | null): CaseSession {
  const { store, load, enqueue, lastStep } = createCaseSync(caseId, fixed);
  let stepCount = 0;

  function isLocked(): boolean {
    const { record } = store.getState();
    return fixed !== undefined || record === null || record.status === 'closed';
  }

  function decide(
    target: Target,
    to: Decision,
    words: { what: string; label: string },
    again: () => boolean,
  ): boolean {
    const before = decisionOn(store.getState().record!, target);
    const step = { ...words, order: ++stepCount, target, before };
    enqueue({ what: words.what, change: { kind: 'decide', target, to }, step, again });
    return true;
  }

  function judge(messageId: string, verdict: Verdict, reason?: FalseAlarmReason): boolean {
    const message = store.getState().view?.messages.find(({ id }) => id === messageId);
    const to = message && decisionFor(message, verdict, reason);
    if (!to || isLocked() || (message.verdict === verdict && message.reason === reason))
      return false;
    const what = `材料 ${message.n}`;
    const label = `${what} ${VERDICT_WORDS[verdict].long}`;
    return decide({ targetType: 'message', targetId: messageId }, to, { what, label }, () =>
      judge(messageId, verdict, reason),
    );
  }

  function setRemoved(entityId: string, isRemoved: boolean): boolean {
    const entity = store.getState().view?.entities.find(({ id }) => id === entityId);
    if (!entity || isLocked() || entity.isRemoved === isRemoved) return false;
    const label = `${isRemoved ? '去掉了' : '放回了'} ${entity.name}`;
    const to: Decision = isRemoved ? { decision: 'rejected' } : null;
    return decide(
      { targetType: 'entity', targetId: entityId },
      to,
      { what: entity.name, label },
      () => setRemoved(entityId, isRemoved),
    );
  }

  function takeBack(step: CaseStep | undefined): CaseStep | undefined {
    if (!step || isLocked()) return undefined;
    enqueue({
      what: `撤销${step.target.targetType === 'entity' ? ' ' : ''}${step.what}`,
      change: { kind: 'decide', target: step.target, to: step.before },
      undoes: step,
      again: () => takeBack(step) !== undefined,
    });
    return step;
  }

  function close(): boolean {
    if (isLocked() || store.getState().view!.counts.open > 0) return false;
    enqueue({ what: '结案', change: { kind: 'close' }, again: close });
    return true;
  }

  function reopen(): boolean {
    if (store.getState().record?.status !== 'closed') return false;
    // 结案前没存上的不留，重新打开以后按现在的样子再改
    store.setState({ failed: [] });
    enqueue({ what: '重新打开', change: { kind: 'reopen' }, again: reopen });
    return true;
  }

  function rename(title: string): boolean {
    const name = fitTitle(title);
    if (isLocked() || !name || name === store.getState().record!.title) return false;
    enqueue({ what: '新名字', change: { kind: 'rename', title: name }, again: () => rename(name) });
    return true;
  }

  function retry() {
    const { failed } = store.getState();
    store.setState({ failed: [] });
    failed.forEach(({ again }) => again());
  }

  return {
    store,
    load,
    judge,
    removeEntity: (entityId) => setRemoved(entityId, true),
    restoreEntity: (entityId) => setRemoved(entityId, false),
    close,
    reopen,
    rename,
    undo: () => takeBack(lastStep()),
    retry,
    hideToast: () => store.setState({ toast: null }),
  };
}

const sessions = new Map<string, CaseSession>();

/** 同一个案件在各页之间共用一份：去别的页面再回来，内容和能撤销的步骤都还在。 */
export function caseSession(caseId: string): CaseSession {
  const known = sessions.get(caseId);
  if (known) return known;
  const made = createCaseSession(caseId);
  sessions.set(caseId, made);
  return made;
}

// 改动先显示、后存，关掉网页时可能还没存完，让浏览器问一句
window.addEventListener('beforeunload', (event) => {
  if (![...sessions.values()].some(({ store }) => store.getState().isSaving)) return;
  event.preventDefault();
  // 旧一些的 Chrome 只认这一句
  event.returnValue = true;
});

const drafts = new WeakMap<CaseDraft, CaseSession>();

/** 没存上的那次分析，只能看。 */
export function draftSession(draft: CaseDraft): CaseSession {
  const known = drafts.get(draft);
  if (known) return known;
  const made = createCaseSession(DRAFT_ID, {
    id: DRAFT_ID,
    title: draft.title,
    status: 'new',
    analysisSnapshot: draft.snapshot,
    reviewDecisions: [],
    events: [],
    createdAt: '',
    updatedAt: '',
    closedAt: null,
  });
  drafts.set(draft, made);
  return made;
}

/** 没有案件时用它，页面就不用处处判断有没有。 */
export const NO_SESSION = createCaseSession('', null);

/** 案件删掉以后调用，同一个编号下次会重新读。 */
export function dropSession(caseId: string): void {
  sessions.delete(caseId);
}
