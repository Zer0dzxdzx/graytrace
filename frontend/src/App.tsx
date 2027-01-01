import { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import LoadErrorBoundary from './components/LoadErrorBoundary';
import WelcomePage from './pages/Welcome';
import { Workbench } from './pages/lazy';

/** 换页回到顶部；带 #锚点 打开时滚到那一节。 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    const target = window.location.hash && document.getElementById(window.location.hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

// Suspense 必须放在路由里面：放在外层时，路由切换属于 transition，React 会一直停在旧页面而不显示加载提示。
const workbench = (
  <LoadErrorBoundary>
    <Suspense fallback={<p className="gt-boot" role="status">正在打开工作台…</p>}>
      <Workbench />
    </Suspense>
  </LoadErrorBoundary>
);

function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/*" element={workbench} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
