import { createContext, useContext } from 'react';
import type { AnalysisCase } from '../api/cases';
import { DRAFT_ID } from '../routes';
import { useAnalysisStore } from '../store/analysisStore';
import type { CaseStep } from './edits';
import {
  caseSession,
  draftSession,
  NO_SESSION,
  type CaseActions,
  type CaseSession,
} from './session';
import type { CaseView } from './types';

/** 案件里的各页能用的东西。案件一定已经读出来了。 */
export interface OpenCase extends CaseActions {
  caseId: string;
  record: AnalysisCase;
  view: CaseView;
  /** 为什么现在不能改：已经结案，或者还没存成案件。能改时是 null。按钮据此禁用 */
  lockedNote: string | null;
  isDraft: boolean;
  isClosed: boolean;
  /** 还有改动在路上 */
  isSaving: boolean;
  canUndo: boolean;
  /** 刚做完的一步，给提示条用。换页后就没有了 */
  toast: CaseStep | null;
  /** 退回最近一步，并回到那一条 */
  undo: () => void;
  hideToast: () => void;
}

export const CaseContext = createContext<OpenCase | null>(null);

/** 在 /cases/:caseId 下面的页面里用。 */
export function useCase(): OpenCase {
  const open = useContext(CaseContext);
  if (!open) throw new Error('useCase 只能用在案件页里');
  return open;
}

/** 按编号拿到案件，不管读没读完。null 和不存在的草稿都当作没有案件。 */
export function useCaseSession(caseId: string | null): CaseSession {
  const draft = useAnalysisStore((state) => state.draft);
  if (caseId === DRAFT_ID) return draft ? draftSession(draft) : NO_SESSION;
  return caseId === null ? NO_SESSION : caseSession(caseId);
}
