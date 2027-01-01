import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { runAnalysis, type AnalysisRunResult } from '../../api/analyze';
import { createCase } from '../../api/cases';
import DEMO_INTEL from '../../constants/demoIntel';
import { messageOf } from '../../utils/errors';
import { formatTime } from '../../utils/time';

/** 新建案件，成功后直接进入它的复核页。 */
export function useCreateCase() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 连点两下时，第二下来得比重新渲染还快，要当场拦住
  const inFlight = useRef(false);
  // 等待期间用户去了别的页面，就不要再把人拉回来
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => {
      onPage.current = false;
    };
  }, []);

  async function create(titlePrefix: string, getSnapshot: () => Promise<AnalysisRunResult>, failure: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const snapshot = await getSnapshot();
      const saved = await createCase(`${titlePrefix} ${formatTime(new Date())}`, snapshot);
      if (onPage.current) navigate(`/review/${saved.id}`);
    } catch (err: unknown) {
      setError(messageOf(err, failure));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return {
    busy,
    error,
    createDemo: () => create('样例案件', () => runAnalysis(DEMO_INTEL), '样例分析失败'),
    saveLatest: (snapshot: AnalysisRunResult) => create('分析案件', async () => snapshot, '案件保存失败'),
  };
}
