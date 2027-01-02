import { vi } from 'vitest';
import { runAnalysis, type AnalysisRunResult } from '../../api/analyze';
import { FakeCaseServer, snapshotOf, forgetAll } from '../../case/fixtures';

/** 测试用：和真后端一样合并一字不差的，把号打码；别的都不认。 */
function analysisOf(contents: string[]): AnalysisRunResult {
  const kept = [...new Set(contents)];
  const masked = kept.map((text) => ({ text: text.replace(/wx_\w+/g, 'wx_****kfmt') }));
  return {
    ...snapshotOf(masked),
    materialNumbers: contents.map((text) => kept.indexOf(text) + 1),
    failedIntelIds: [],
  };
}

/** 测试用：分析马上成功，案件存在内存里。测试文件要先 vi.mock('../../api/analyze')。 */
export function startFakeServer() {
  const server = new FakeCaseServer();
  vi.stubGlobal('fetch', server.fetch);
  forgetAll();
  const analyze = vi
    .mocked(runAnalysis)
    .mockReset()
    .mockImplementation(async (items) => analysisOf(items.map(({ content }) => content)));
  return { server, analyze };
}

/** 一个由测试决定什么时候有结果的分析 */
export function heldAnalysis() {
  let resolve: () => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const result = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return {
    resolve,
    reject,
    run: async (items: Array<{ content: string }>) => {
      await result;
      return analysisOf(items.map(({ content }) => content));
    },
  };
}
