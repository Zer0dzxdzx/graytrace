import { useMemo } from 'react';
import type { AnalysisRunResult } from '../../api/analyze';
import { useAnalysisStore } from '../../store/analysisStore';
import { messageTimes } from '../../utils/maskDiff';
import type { WithTimes } from './quotes';

/** 给分析结果补上每条材料的发送时间。只有浏览器里最近一次分析才有导入时的原文，别的结果对不出来。 */
export function useWithTimes(result: AnalysisRunResult): AnalysisRunResult & WithTimes {
  const input = useAnalysisStore((s) => (s.lastResult?.cleanIntels === result.cleanIntels ? s.lastInput : null));
  return useMemo(() => ({
    ...result,
    messageTimes: messageTimes(input ?? [], result.cleanIntels.map((item) => item.cleanTextMasked)),
  }), [input, result]);
}
