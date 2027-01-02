import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import { listCases } from '../api/cases';
import LoadingPage from '../components/LoadingPage';
import { notice, routes } from '../routes';
import { useAnalysisStore } from '../store/analysisStore';

const goTo = (to: string) => <Navigate to={to} replace />;

function OldReview() {
  const { caseId = '' } = useParams();
  return goTo(routes.work(caseId));
}

/** 旧地址里是报告编号，要先查它属于哪个案件。 */
function OldReport() {
  const { reportId } = useParams();
  const { hash } = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    let isGone = false;
    const leave = (to: string, state?: unknown) => {
      if (!isGone) navigate(to, { replace: true, state });
    };
    listCases().then(
      ({ items }) => {
        const found = items.find((item) => item.reportId === reportId);
        if (found) leave(routes.report(found.id, hash.slice(1)));
        else leave(routes.cases, notice('这份报告不在你的案件里。'));
      },
      // 读不出列表时，案件页自己会说明原因
      () => leave(routes.cases),
    );
    return () => {
      isGone = true;
    };
  }, [reportId, hash, navigate]);

  return <LoadingPage title="报告">正在找这份报告…</LoadingPage>;
}

/** 改版前的地址，收藏夹和旧文档里还有。 */
function Redirects() {
  const current = useAnalysisStore((state) => state.currentCaseId);
  const work = current ? routes.work(current) : routes.cases;
  return (
    <Routes>
      <Route path="clean" element={goTo(work)} />
      <Route path="dashboard" element={goTo(work)} />
      <Route
        path="link"
        element={goTo(current ? routes.work(current, { view: 'list' }) : routes.cases)}
      />
      <Route path="review" element={goTo(routes.cases)} />
      <Route path="review/:caseId" element={<OldReview />} />
      <Route path="report/:reportId" element={<OldReport />} />
      <Route path="collectors" element={goTo(routes.sources())} />
      <Route path="*" element={goTo(routes.import)} />
    </Routes>
  );
}

export default Redirects;
