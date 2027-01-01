import './styles/workbench.css';
import { App as AntdApp, ConfigProvider } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { Routes, Route, Navigate } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import {
  CleanAgentPage, CollectorsPage, DashboardPage, ImportPage, LinkAgentPage, ReportPage, ReviewPage,
} from './pages/lazy';
import antdTheme from './styles/antdTheme';

function Workbench() {
  return (
    <ConfigProvider theme={antdTheme} locale={zhCN}>
      <AntdApp>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="collectors" element={<CollectorsPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="clean" element={<CleanAgentPage />} />
            <Route path="link" element={<LinkAgentPage />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="review" element={<ReviewPage />} />
            <Route path="review/:caseId" element={<ReviewPage />} />
            <Route path="report/:id" element={<ReportPage />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
        </Routes>
      </AntdApp>
    </ConfigProvider>
  );
}

export default Workbench;
