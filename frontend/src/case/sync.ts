import { createStore, type StoreApi } from 'zustand/vanilla';
import { getCase, type AnalysisCase } from '../api/cases';
import { ApiError } from '../api/request';
import { messageOf } from '../utils/errors';
import { buildCase } from './buildCase';
import { applyChange, placeOf, sendChange, type Change } from './changes';
import {
  isOutdated,
  NO_EDITS,
  rolledBack,
  withEdit,
  withoutEdit,
  type CaseStep,
  type Edit,
} from './edits';
import type { CaseView } from './types';

/** 没存上、已经退回去的改动 */
export interface FailedChange {
  /** 「材料 3」「撤销材料 3」「结案」 */
  what: string;
  why: string;
  change: Change;
  /** 返回 false 表示没有照做 */
  again: () => boolean;
}

export interface CaseState {
  load: 'loading' | 'ready' | 'missing' | 'failed';
  /** 读取失败的原因。load 还是 ready 时，表示没能刷新，看到的是之前的内容 */
  loadError: string | null;
  /** 页面上该显示的案件：服务器里的样子，加上还没存完的改动 */
  record: AnalysisCase | null;
  view: CaseView | null;
  isSaving: boolean;
  failed: FailedChange[];
  canUndo: boolean;
  /** 提示条上的那一步，没有就不显示 */
  toast: CaseStep | null;
}

export interface CaseSync {
  store: StoreApi<CaseState>;
  /** 从服务器读一遍。已经有内容时先照旧显示 */
  load: () => void;
  /** 先显示，再排队存 */
  enqueue: (edit: Edit) => void;
  lastStep: () => CaseStep | undefined;
}

/** 结案或重新打开没存上，可是别的窗口已经做了，就不用再提。 */
function isDoneElsewhere({ change }: FailedChange, { status }: AnalysisCase): boolean {
  if (change.kind === 'close') return status === 'closed';
  return change.kind === 'reopen' && status !== 'closed';
}

/**
 * 一个案件和服务器的来往。改动先显示出来，再一个接一个发；某一个没存上，只退回那一个，后面的照发。
 * 传了 fixed 就不和服务器来往，只能看：草稿，或者 null（没有案件）。
 */
export function createCaseSync(caseId: string, fixed?: AnalysisCase | null): CaseSync {
  const isFixed = fixed !== undefined;
  /** 服务器里的样子 */
  let saved = fixed ?? null;
  let edits = NO_EDITS;
  /** 请求排成一队。读取也在队里，所以读回来的不会比刚存的旧 */
  let queue = Promise.resolve();
  let isLoadQueued = false;

  const store = createStore<CaseState>(() => ({
    load: saved ? 'ready' : isFixed ? 'missing' : 'loading',
    loadError: null,
    record: saved,
    view: saved && buildCase(saved),
    isSaving: false,
    failed: [],
    canUndo: false,
    toast: null,
  }));

  function show(more: Partial<CaseState> = {}) {
    const record =
      saved && edits.pending.reduce((shown, { change }) => applyChange(shown, change), saved);
    store.setState({
      record,
      view: record && buildCase(record),
      isSaving: edits.pending.length > 0,
      canUndo: edits.steps.length > 0 && record?.status !== 'closed',
      ...more,
    });
  }

  function load() {
    if (isFixed || isLoadQueued) return;
    isLoadQueued = true;
    store.setState({ load: saved ? 'ready' : 'loading', loadError: null });
    queue = queue.then(read);
  }

  async function read() {
    try {
      const record = await getCase(caseId);
      saved = record;
      const failed = store.getState().failed.filter((item) => !isDoneElsewhere(item, record));
      show({ load: 'ready', failed });
    } catch (error) {
      const why = messageOf(error, '案件没有读出来');
      if (error instanceof ApiError && error.status === 404) {
        saved = null;
        edits = NO_EDITS;
        show({ load: 'missing' });
      } else store.setState({ load: saved ? 'ready' : 'failed', loadError: why });
    } finally {
      isLoadQueued = false;
    }
  }

  function enqueue(edit: Edit) {
    edits = withEdit(edits, edit);
    const place = placeOf(edit.change);
    const failed = store.getState().failed.filter(({ change }) => placeOf(change) !== place);
    show({ failed, toast: edit.step ?? null });
    queue = queue.then(() => save(edit));
  }

  async function save(edit: Edit) {
    // 它要撤销的那一步没存上，已经一起退掉了
    if (!edits.pending.includes(edit)) return;
    try {
      const progress = await sendChange(caseId, edit.change);
      saved = { ...saved!, ...progress };
      edits = withoutEdit(edits, edit);
      // 存上了，说明连得上，手里的也是最新的
      show({ loadError: null });
    } catch (error) {
      giveUp(edit, messageOf(error, '没有存上'));
      // 别的窗口已经结案，或者案件不在了，重新读一遍
      if (error instanceof ApiError && (error.status === 404 || error.status === 409)) load();
    }
  }

  function giveUp(edit: Edit, why: string) {
    const { failed, toast } = store.getState();
    const { what, change, again, step } = edit;
    const isForgotten = isOutdated(edits, edit);
    edits = rolledBack(edits, edit, saved!);
    show({
      failed: isForgotten ? failed : [...failed, { what, why, change, again }],
      toast: toast === step ? null : toast,
    });
  }

  return { store, load, enqueue, lastStep: () => edits.steps.at(-1) };
}
