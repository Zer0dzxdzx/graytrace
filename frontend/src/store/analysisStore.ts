import { create } from 'zustand';
import { persist, createJSONStorage, type StateStorage } from 'zustand/middleware';
import type { CaseSnapshot } from '../api/cases';
import { DRAFT_ID } from '../routes';
import type { Box } from '../utils/chatBubbles';

/** 分析成功、但没存成案件的那一次 */
export interface CaseDraft {
  title: string;
  snapshot: CaseSnapshot;
  /** 为什么没存上，给人看的 */
  problem: string;
}

/** 这次分析在本标签页里留下的原件。只给「看打码前」和「截图原样」用，不发给案件接口。 */
export interface CaseOriginals {
  /** 第 n 条材料打码前的文字是 texts[n - 1] */
  texts: string[];
  picture?: CasePicture;
}

/** 上传的截图，号码已经涂黑 */
export interface CasePicture {
  /** blob: 地址 */
  url: string;
  width: number;
  height: number;
  /** 第 n 条材料在图上的位置是 boxes[n - 1] */
  boxes: Array<Box | null>;
}

interface AnalysisStore {
  /** 正在处理的案件。顶栏的四站和旧地址都指向它，可能是 draft */
  currentCaseId: string | null;
  draft: CaseDraft | null;
  originals: (CaseOriginals & { caseId: string }) | null;

  openCase: (caseId: string) => void;
  /** 分析完，案件也存好了 */
  caseCreated: (caseId: string, originals: CaseOriginals) => void;
  /** 分析完，案件没存上 */
  keepDraft: (draft: CaseDraft, originals: CaseOriginals) => void;
  /** 草稿补存上了。存的这会儿又分析了别的，就什么都不改 */
  draftSaved: (draft: CaseDraft, caseId: string) => void;
  /** 案件删了，或者打不开了 */
  forgetCase: (caseId: string) => void;
}

/** 存不下（内容太大，或者隐私模式）时只留在内存里，刷新后就没有了，不报错。 */
const tabStorage: StateStorage = {
  getItem: (name) => sessionStorage.getItem(name),
  setItem: (name, value) => {
    try {
      sessionStorage.setItem(name, value);
    } catch {
      sessionStorage.removeItem(name);
    }
  },
  removeItem: (name) => sessionStorage.removeItem(name),
};

const EMPTY = {
  currentCaseId: null,
  draft: null,
  originals: null,
};

/** 只在本标签页有效：刷新还在，关掉就没了。截图太大，只留在内存里。 */
export const useAnalysisStore = create<AnalysisStore>()(
  persist(
    (set) => ({
      ...EMPTY,
      openCase: (caseId) => set({ currentCaseId: caseId }),
      caseCreated: (caseId, originals) =>
        set({ currentCaseId: caseId, draft: null, originals: { ...originals, caseId } }),
      keepDraft: (draft, originals) =>
        set({ currentCaseId: DRAFT_ID, draft, originals: { ...originals, caseId: DRAFT_ID } }),
      draftSaved: (draft, caseId) =>
        set((state) =>
          state.draft !== draft
            ? state
            : {
                // 可能已经去看别的案件了
                currentCaseId: state.currentCaseId === DRAFT_ID ? caseId : state.currentCaseId,
                draft: null,
                originals:
                  state.originals?.caseId === DRAFT_ID
                    ? { ...state.originals, caseId }
                    : state.originals,
              },
        ),
      forgetCase: (caseId) =>
        set(({ currentCaseId, originals }) => ({
          currentCaseId: currentCaseId === caseId ? null : currentCaseId,
          originals: originals?.caseId === caseId ? null : originals,
        })),
    }),
    {
      name: 'p2i-analysis',
      storage: createJSONStorage(() => tabStorage),
      version: 1,
      partialize: ({ currentCaseId, draft, originals }) => ({
        currentCaseId,
        draft,
        originals: originals && { caseId: originals.caseId, texts: originals.texts },
      }),
    },
  ),
);

/** 某个案件的原件。从列表打开的旧案件、换了标签页，就没有。 */
export function useOriginals(caseId: string): CaseOriginals | null {
  return useAnalysisStore(({ originals }) => (originals?.caseId === caseId ? originals : null));
}
