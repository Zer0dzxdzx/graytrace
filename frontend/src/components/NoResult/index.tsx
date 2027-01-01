import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { runAnalysis, type AnalysisRunResult } from '../../api/analyze';
import DEMO_INTEL from '../../constants/demoIntel';
import { useAnalysisStore } from '../../store/analysisStore';
import { messageOf } from '../../utils/errors';
import EmptyState from '../EmptyState';

interface NoResultProps {
  title: string;
  children: ReactNode;
  /** 样例跑完以后做什么。不写就留在这一页，页面会自己换成结果 */
  onDone?: (result: AnalysisRunResult) => void;
}

/** 还没有分析结果时，各页都给同样的两条路：跑一遍样例，或去导入自己的情报。 */
function NoResult({ title, children, onDone }: NoResultProps) {
  const error = useAnalysisStore((s) => s.error);
  const [loading, setLoading] = useState(false);

  async function loadDemo() {
    setLoading(true);
    try {
      const result = await runAnalysis(DEMO_INTEL);
      useAnalysisStore.getState().setResult(DEMO_INTEL, result);
      onDone?.(result);
    } catch (err: unknown) {
      useAnalysisStore.getState().setError(messageOf(err, '样例分析失败'));
    } finally {
      setLoading(false);
    }
  }

  if (error) {
    return (
      <div className="wb-alert wb-alert--red" role="alert">
        <strong>分析失败</strong>
        <p>{error}</p>
        <div className="wb-actions">
          <button type="button" className="wb-btn" disabled={loading} onClick={loadDemo}>{loading ? '正在分析…' : '重新跑一遍样例'}</button>
          <Link className="wb-btn" to="/import">返回情报导入</Link>
        </div>
      </div>
    );
  }

  return (
    <EmptyState
      title={title}
      actions={(
        <>
          <button type="button" className="wb-btn wb-btn--fill" disabled={loading} onClick={loadDemo}>{loading ? '正在分析…' : '跑一遍样例'}</button>
          <Link className="wb-btn" to="/import">前往情报导入</Link>
        </>
      )}
    >
      {children}
    </EmptyState>
  );
}

export default NoResult;
