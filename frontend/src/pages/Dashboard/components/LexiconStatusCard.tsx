import { useEffect, useState } from 'react';
import { getLexiconStats, type LexiconStats } from '../../../api/lexicon';

interface LexiconStatusCardProps {
  onOpenDrawer: () => void;
  refreshKey?: number;
}

/** 词库里有多少词、有几条等人审核。 */
function LexiconStatusCard({ onOpenDrawer, refreshKey = 0 }: LexiconStatusCardProps) {
  const [stats, setStats] = useState<LexiconStats | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    let cancelled = false;
    setState('loading');
    getLexiconStats()
      .then((data) => {
        if (cancelled) return;
        setStats(data);
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('failed');
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (state === 'loading') return <p className="wb-note" role="status">正在读取词库状态…</p>;

  if (state === 'failed' || !stats) {
    return (
      <div className="wb-alert wb-alert--ink">
        <strong>词库状态暂不可用</strong>
        <p>请确认后端服务可用后再查看候选区。</p>
        <button type="button" className="wb-btn" aria-label="查看候选词审核说明" onClick={onOpenDrawer}>查看审核说明</button>
      </div>
    );
  }

  return (
    <>
      <dl className="wb-facts">
        <div><dt>主词库</dt><dd>{stats.mainLexiconSize} 条</dd></div>
        <div><dt>候选区</dt><dd>{stats.pendingCount} 条待审</dd></div>
        <div><dt>版本</dt><dd>{stats.lexiconVersion}</dd></div>
      </dl>
      <button type="button" className="wb-btn dash-lexicon__open" onClick={onOpenDrawer}>审核候选词</button>
    </>
  );
}

export default LexiconStatusCard;
