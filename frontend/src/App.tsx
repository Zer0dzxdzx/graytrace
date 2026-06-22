import { App as AntdApp, ConfigProvider } from 'antd';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import AppLayout from './layouts/AppLayout';
import WelcomePage from './pages/Welcome';
import CollectorsPage from './pages/Collectors';
import ImportPage from './pages/Import';
import DashboardPage from './pages/Dashboard';
import ReviewPage from './pages/Review';
import ReportPage from './pages/Report';
import CleanAgentPage from './pages/CleanAgent';
import LinkAgentPage from './pages/LinkAgent';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

const appTheme = {
  token: {
    colorPrimary: '#2563eb',
    colorInfo: '#2563eb',
    colorSuccess: '#16a34a',
    colorWarning: '#f97316',
    colorError: '#dc2626',
    colorTextBase: '#0f172a',
    colorBgLayout: '#f6f8fc',
    borderRadius: 12,
    wireframe: false,
  },
  components: {
    Card: {
      borderRadiusLG: 20,
    },
    Button: {
      borderRadius: 10,
      controlHeight: 38,
    },
    Table: {
      headerBg: '#f8fafc',
      headerColor: '#334155',
    },
  },
};

function App() {
  return (
    <ConfigProvider theme={appTheme}>
      <AntdApp>
        <BrowserRouter>
          <ScrollToTop />
          <Routes>
            <Route path="/" element={<WelcomePage />} />
            <Route element={<AppLayout />}>
              <Route path="/collectors" element={<CollectorsPage />} />
              <Route path="/import" element={<ImportPage />} />
              <Route path="/clean" element={<CleanAgentPage />} />
              <Route path="/link" element={<LinkAgentPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/review" element={<ReviewPage />} />
              <Route path="/review/:caseId" element={<ReviewPage />} />
              <Route path="/report/:id" element={<ReportPage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
