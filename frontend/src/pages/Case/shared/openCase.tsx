import { act, render, screen } from '@testing-library/react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { AnalysisCase } from '../../../api/cases';
import { FakeCaseServer } from '../../../case/fixtures';
import { dropSession } from '../../../case/session';
import Actions from '../Actions';
import CasePage from '..';
import ReportPage from '../Report';

/** 测试用：连着假后端打开处置页或报告页，第一个案件是要看的那个。等页面画出来才返回。 */
export async function openCase(path: string, ...cases: AnalysisCase[]): Promise<FakeCaseServer> {
  const server = new FakeCaseServer(...cases);
  vi.stubGlobal('fetch', server.fetch);
  window.history.replaceState(null, '', path);
  render(
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route path="cases" element={<p>别的页面</p>} />
        <Route path="cases/:caseId" element={<CasePage />}>
          <Route index element={<p>别的页面</p>} />
          <Route path="actions" element={<Actions />} />
          <Route path="report" element={<ReportPage />} />
        </Route>
      </Routes>
    </BrowserRouter>,
  );
  await screen.findByRole('complementary');
  return server;
}

export function forget(...ids: string[]): void {
  ids.forEach(dropSession);
  vi.unstubAllGlobals();
}

/** 换一个地址，像点了链接一样 */
export const goTo = (address: string) =>
  act(async () => {
    window.history.pushState(null, '', address);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
