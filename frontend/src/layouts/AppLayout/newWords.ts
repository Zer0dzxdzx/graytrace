import { create } from 'zustand';
import { getLexiconStats } from '../../api/lexicon';

/** 等着审的新词有几个，写在顶栏「黑话词库」后面。还不知道时是 0，不显示。 */
export const useNewWords = create<{ count: number }>(() => ({ count: 0 }));

/** 打开网页时读一次；分析完、审完新词以后，由那一页再调一次。 */
export async function refreshNewWords(): Promise<void> {
  try {
    const { pendingCount } = await getLexiconStats();
    useNewWords.setState({ count: pendingCount });
  } catch {
    // 只是个提醒，读不到就留着原来的数，词库页会说明原因
  }
}
