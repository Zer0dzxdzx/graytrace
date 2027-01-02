import { Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import LoadErrorBoundary from './components/LoadErrorBoundary';
import WelcomePage from './pages/Welcome';
import { Workbench } from './pages/lazy';

/** 换页回到顶部。地址里带 #section-003 的，由报告页画完章节以后自己滚过去：这时那一节还没画出来。 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    // 要带花括号：新的 Chrome 里 scrollTo 会返回 Promise，React 会把它当成清理函数
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

// 首页不用下载工作台，所以加载提示只包着工作台，不包首页
const workbench = (
  <LoadErrorBoundary>
    <Suspense
      fallback={
        <p className="gt-boot" role="status">
          正在打开工作台…
        </p>
      }
    >
      <Workbench />
    </Suspense>
  </LoadErrorBoundary>
);

function App() {
  // 换地址要马上生效：快捷键连按三下时，第二下就得看到已经换过去的那一条
  return (
    <BrowserRouter useTransitions={false}>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/*" element={workbench} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
