import { useCallback, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useStore } from 'zustand';
import { deleteCase, listCases, renameCase, type CaseListItem } from '../api/cases';
import { ApiError } from '../api/request';
import { useAnalysisStore } from '../store/analysisStore';
import { messageOf } from '../utils/errors';
import { useOnReturn } from '../utils/useOnReturn';
import { caseSession, dropSession } from './session';
import { useCaseSession } from './useCase';
import { useRun } from './useCreateCase';

/** 刚在案件里判完就来看列表时，最后几下可能还在存。 */
function useIsSaving(): boolean {
  const currentCaseId = useAnalysisStore((state) => state.currentCaseId);
  return useStore(useCaseSession(currentCaseId).store, (state) => state.isSaving);
}

export interface CaseList {
  /** 没读出来过是 null */
  cases: CaseListItem[] | null;
  problem: string | null;
  isLoading: boolean;
  reload: () => void;
  /** 下面两个没成会抛错，message 给人看 */
  rename: (id: string, title: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** 这位访客的全部案件，最近改动的在前。 */
export function useCases(): CaseList {
  const [cases, setCases] = useState<CaseListItem[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isLoading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const isSaving = useIsSaving();
  const isAnalyzing = useRun(({ phase }) => phase === 'running');

  // 存完、分析完再读一遍，才是最后的样子
  useEffect(() => {
    let isOld = false;
    setLoading(true);
    listCases()
      .then(({ items }) => {
        if (isOld) return;
        setCases(items);
        setProblem(null);
      })
      .catch((error: unknown) => {
        if (!isOld) setProblem(messageOf(error, '请稍后再试'));
      })
      .finally(() => {
        if (!isOld) setLoading(false);
      });
    return () => {
      isOld = true;
    };
  }, [attempt, isSaving, isAnalyzing]);

  const reload = useCallback(() => setAttempt((count) => count + 1), []);
  useOnReturn(reload);

  async function rename(id: string, title: string) {
    const { title: saved, updatedAt } = await renameCase(id, title);
    setCases(
      (now) =>
        now && now.map((item) => (item.id === id ? { ...item, title: saved, updatedAt } : item)),
    );
    // 案件页也跟着换，点进去就是新名字
    caseSession(id).load();
  }

  async function remove(id: string) {
    try {
      await deleteCase(id);
    } catch (error) {
      // 在别的窗口已经删了，也算删掉了
      if (!(error instanceof ApiError && error.status === 404)) throw error;
    }
    // 先从页面上拿掉，再清掉读进来的那份；反过来的话，页面会以为还没读，又去读一遍
    flushSync(() => setCases((now) => now && now.filter((item) => item.id !== id)));
    dropSession(id);
    useAnalysisStore.getState().forgetCase(id);
  }

  return {
    cases,
    problem,
    isLoading,
    reload,
    rename,
    remove,
  };
}
