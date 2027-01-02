import './styles/base.css';
import './styles/layout.css';
import './styles/kit/controls.css';
import './styles/kit/notes.css';
import './styles/kit/rows.css';
import './styles/kit/strip.css';
import { Routes, Route } from 'react-router-dom';
import AppLayout from './layouts/AppLayout';
import CasePage from './pages/Case';
import {
  ActionsPage,
  CasesPage,
  ImportPage,
  LexiconPage,
  ReportPage,
  ShotPage,
  SourcesPage,
  WorkPage,
} from './pages/lazy';
import Redirects from './pages/Redirects';

function Workbench() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="import" element={<ImportPage />} />
        <Route path="import/shot" element={<ShotPage />} />
        <Route path="cases" element={<CasesPage />} />
        <Route path="cases/:caseId" element={<CasePage />}>
          <Route index element={<WorkPage />} />
          <Route path="actions" element={<ActionsPage />} />
          <Route path="report" element={<ReportPage />} />
        </Route>
        <Route path="lexicon" element={<LexiconPage />} />
        <Route path="sources" element={<SourcesPage />} />
        <Route path="*" element={<Redirects />} />
      </Route>
    </Routes>
  );
}

export default Workbench;
