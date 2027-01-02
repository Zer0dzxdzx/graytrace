import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import type { RawIntelImportRequest } from '../../../contracts/generated/types';
import { runAnalysis } from '../api/analyze';
import { createCase, type CaseSnapshot } from '../api/cases';
import { refreshNewWords } from '../layouts/AppLayout/newWords';
import { WorkPage } from '../pages/lazy';
import { DRAFT_ID, routes } from '../routes';
import { useAnalysisStore, type CaseOriginals, type CasePicture } from '../store/analysisStore';
import type { Box } from '../utils/chatBubbles';
import { messageOf } from '../utils/errors';
import { visibleText } from '../utils/visible';
import { isoTime } from './time';
import { caseTitle } from './title';

export interface BatchItem {
  content: string;
  sourceType: RawIntelImportRequest['sourceType'];
  /** 文件里写着的发送时间。没写就空着，别填现在的时间 */
  createdAt?: string;
  /** 回原系统找它的线索：「截图第 2 条」 */
  origin?: string;
  /** 在截图上的位置 */
  box?: Box | null;
}

export interface Batch {
  items: BatchItem[];
  /** 号码已经涂黑的截图 */
  picture?: Omit<CasePicture, 'boxes'>;
}

type Run =
  | { phase: 'idle' }
  | { phase: 'running'; page: string; items: BatchItem[]; since: number; isSlow: boolean }
  | { phase: 'failed'; page: string; batch: Batch; problem: string };

/** 这么快就分析完的，不换画面，免得闪一下 */
const QUICK_MS = 300;

/** 放在页面外面：走开再回来，还是这一批，不会又开始一次。别的页面也能看现在到哪了。 */
export const useRun = create<Run>(() => ({ phase: 'idle' }));

/** 开着能看见这次分析的页面时，用它跳转。走开了就是 null，分析完也不把人拽走。 */
let goTo: ((path: string) => void) | null = null;

const noteOrNothing = <T>(notes: Array<T | null>) =>
  notes.some((note) => note !== null) ? notes : undefined;

async function analyze({
  items,
  picture,
}: Batch): Promise<{ snapshot: CaseSnapshot; originals: CaseOriginals }> {
  const now = new Date().toISOString();
  const sent = items.map(({ content, sourceType, createdAt = now }) => ({
    content,
    sourceType,
    createdAt,
  }));
  const result = await runAnalysis(sent);
  // 一字不差的合并成一条，时间、出处和位置都用先放进来的那条的
  const sources = result.cleanIntels.map((_, i) => items[result.materialNumbers.indexOf(i + 1)]);
  return {
    snapshot: {
      ...result,
      messageTimes: noteOrNothing(
        sources.map(({ createdAt }) => (createdAt ? isoTime(createdAt) : null)),
      ),
      messageOrigins: noteOrNothing(sources.map(({ origin }) => origin ?? null)),
    },
    originals: {
      texts: sources.map(({ content }) => visibleText(content)),
      picture: picture && { ...picture, boxes: sources.map(({ box }) => box ?? null) },
    },
  };
}

/** 分析，存成案件，返回案件编号。分析成了但没存上，就留成草稿。 */
async function createFrom(batch: Batch): Promise<string> {
  const { snapshot, originals } = await analyze(batch);
  void refreshNewWords();
  const title = caseTitle(snapshot);
  const store = useAnalysisStore.getState();
  if (store.originals?.picture) URL.revokeObjectURL(store.originals.picture.url);
  try {
    const { id } = await createCase(title, snapshot);
    store.caseCreated(id, originals);
    return id;
  } catch (error) {
    store.keepDraft({ title, snapshot, problem: messageOf(error, '案件没有存上') }, originals);
    return DRAFT_ID;
  }
}

/** 一次只分析一批。返回 true = 分析完了，放进来的内容可以清掉。 */
async function start(batch: Batch, page: string): Promise<boolean> {
  if (useRun.getState().phase === 'running') return false;
  const running: Run = {
    phase: 'running',
    page,
    items: batch.items,
    since: Date.now(),
    isSlow: false,
  };
  useRun.setState(running, true);
  const timer = setTimeout(() => useRun.setState({ ...running, isSlow: true }, true), QUICK_MS);
  try {
    const caseId = await createFrom(batch);
    useRun.setState({ phase: 'idle' }, true);
    goTo?.(routes.work(caseId));
    return true;
  } catch (error) {
    useRun.setState(
      { phase: 'failed', page, batch, problem: messageOf(error, '请稍后再试') },
      true,
    );
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface CreateCase {
  /** 正在分析，按钮先停用 */
  isBusy: boolean;
  /** 等了一小会儿还没完：把整页换成 <Running {...running} /> */
  running: { items: BatchItem[]; since: number } | null;
  /** 在这一页开始的那一批没成：为什么，是哪一批。重试就是再 start 一次 */
  failed: { problem: string; batch: Batch } | null;
  /** 分析、存成案件、跳到研判页。正在分析时再点不算。分析完了返回 true */
  start: (batch: Batch) => Promise<boolean>;
}

/** 能「开始分析」的页面都用它：导入、核对截图、采集来源。 */
export function useCreateCase(): CreateCase {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const run = useRun();
  useEffect(() => {
    goTo = navigate;
    return () => {
      goTo = null;
    };
  }, [navigate]);
  useEffect(() => {
    // 提前下载，分析完马上能看。下载失败不要紧，跳过去时会再下载一次
    WorkPage.preload().catch(() => undefined);
  }, []);

  return {
    isBusy: run.phase === 'running',
    running: run.phase === 'running' && run.isSlow ? run : null,
    failed: run.phase === 'failed' && run.page === pathname ? run : null,
    start: (batch) => start(batch, pathname),
  };
}
