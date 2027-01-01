import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { AnalysisRunResult } from '../api/analyze';
import type { RawIntelImportRequest } from '../../../contracts/generated/types';

interface AnalysisStore {
  lastResult: AnalysisRunResult | null;
  lastInput: RawIntelImportRequest[] | null;
  error: string | null;
  setResult: (input: RawIntelImportRequest[], result: AnalysisRunResult) => void;
  setError: (error: string) => void;
  clear: () => void;
}

// sessionStorage persist：同一 tab 刷新或返回 /dashboard /link /report/:id 时
// lastResult 还在；关浏览器 tab 自然清空（不污染下一次 demo 会话）。
export const useAnalysisStore = create<AnalysisStore>()(
  persist(
    (set) => ({
      lastResult: null,
      lastInput: null,
      error: null,
      setResult: (input, result) => set({ lastInput: input, lastResult: result, error: null }),
      // 这一次没跑成，上一次的结果还留着
      setError: (error) => set({ error }),
      clear: () => set({ lastResult: null, lastInput: null, error: null }),
    }),
    {
      name: 'p2i-analysis',
      storage: createJSONStorage(() => sessionStorage),
      // 不持久化 error：transient UI 状态，刷新后应清空。
      partialize: (state) => ({ lastResult: state.lastResult, lastInput: state.lastInput }),
      version: 1,
    },
  ),
);
