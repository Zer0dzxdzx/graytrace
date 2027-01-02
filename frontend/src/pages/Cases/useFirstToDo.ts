import { useEffect } from 'react';
import { useStore } from 'zustand';
import { firstToDo } from '../../case/buildCase';
import type { CaseMessage } from '../../case/types';
import { useCaseSession } from '../../case/useCase';

export interface FirstToDo {
  message: CaseMessage;
  /** 这条里认出的账号、群和黑话，要在原话里标出来 */
  names: string[];
}

/** 一个案件接着该看哪条。提前把它读进来，点进去就不用再等。 */
export function useFirstToDo(caseId: string | null): FirstToDo | null {
  const session = useCaseSession(caseId);
  const view = useStore(session.store, (state) => state.view);
  useEffect(() => session.load(), [session]);
  const message = view && firstToDo(view);
  if (!message) return null;
  return {
    message,
    names: view.entities
      .filter(({ id }) => message.entityIds.includes(id))
      .map(({ valueMasked }) => valueMasked),
  };
}
