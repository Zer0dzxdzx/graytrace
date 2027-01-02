import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BrowserRouter, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { caseOf, FakeCaseServer, forgetAll } from '../case/fixtures';
import { useAnalysisStore } from '../store/analysisStore';
import Redirects from './Redirects';

let server: FakeCaseServer;

beforeEach(() => {
  forgetAll();
  server = new FakeCaseServer(caseOf());
  vi.stubGlobal('fetch', server.fetch);
});
afterEach(() => vi.unstubAllGlobals());

function Landed() {
  const { pathname, search, hash, state } = useLocation();
  return (
    <p>
      到了 {pathname + search + hash} {state?.notice}
    </p>
  );
}

/** 打开旧地址，返回最后停在哪里，和带来的那句话 */
async function open(path: string): Promise<string | null> {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        {['import', 'cases/*', 'sources'].map((known) => (
          <Route key={known} path={known} element={<Landed />} />
        ))}
        <Route path="*" element={<Redirects />} />
      </Routes>
    </MemoryRouter>,
  );
  return (await screen.findByText(/^到了/)).textContent!.replace('到了 ', '').trim();
}

const withCase = () => useAnalysisStore.getState().openCase('c1');

it('/clean opens the current case', async () => {
  withCase();
  expect(await open('/clean')).toBe('/cases/c1');
});

it('/clean opens the list when there is no case', async () => {
  expect(await open('/clean')).toBe('/cases');
});

it('/dashboard opens the current case', async () => {
  withCase();
  expect(await open('/dashboard')).toBe('/cases/c1');
});

it('/dashboard opens the list when there is no case', async () => {
  expect(await open('/dashboard')).toBe('/cases');
});

it('/link opens the current case as a list', async () => {
  withCase();
  expect(await open('/link')).toBe('/cases/c1?view=list');
});

it('/link opens the list of cases when there is no case', async () => {
  expect(await open('/link')).toBe('/cases');
});

it('/review opens the list of cases', async () => {
  withCase();
  expect(await open('/review')).toBe('/cases');
});

it('/review/:id opens that case', async () => {
  expect(await open('/review/abc')).toBe('/cases/abc');
});

it('/report/:id finds the case by its report and keeps the section', async () => {
  expect(await open('/report/rpt-1#section-003')).toBe('/cases/c1/report#section-003');
});

it('/report/:id of an unknown report opens the list and says why', async () => {
  expect(await open('/report/rpt-9')).toBe('/cases 这份报告不在你的案件里。');
});

it('/report/:id does not claim the report is missing when the list could not be read', async () => {
  server.failures = ['offline'];
  expect(await open('/report/rpt-1')).toBe('/cases');
});

it('/collectors opens the sources', async () => {
  expect(await open('/collectors')).toBe('/sources');
});

it('anything else opens the import', async () => {
  expect(await open('/no/such/page')).toBe('/import');
});

it('replaces the old address, so going back does not land on it again', async () => {
  window.history.replaceState(null, '', '/collectors');
  const before = window.history.length;
  render(
    <BrowserRouter>
      <Routes>
        <Route path="sources" element={<Landed />} />
        <Route path="*" element={<Redirects />} />
      </Routes>
    </BrowserRouter>,
  );
  await screen.findByText(/^到了/);
  expect(window.history.length).toBe(before);
});
