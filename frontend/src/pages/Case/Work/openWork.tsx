import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import type { AnalysisCase } from '../../../api/cases';
import { caseOf, FakeCaseServer } from '../../../case/fixtures';
import CasePage from '..';
import WorkPage from '.';

/* 只给测试用：把研判页放在真的案件外框里打开，后面接内存里的假服务器。 */

export function serve(...cases: AnalysisCase[]): FakeCaseServer {
  const server = new FakeCaseServer(...(cases.length > 0 ? cases : [caseOf()]));
  vi.stubGlobal('fetch', server.fetch);
  return server;
}

/** 打开一个地址，等案件读出来 */
export async function openWork(path = '/cases/c1') {
  window.history.replaceState(null, '', path);
  const utils = render(
    <BrowserRouter useTransitions={false}>
      <Routes>
        <Route path="/" element={<h1>导入页</h1>} />
        <Route path="cases" element={<h1>案件列表</h1>} />
        <Route path="cases/:caseId" element={<CasePage />}>
          <Route index element={<WorkPage />} />
          <Route path="actions" element={<h1>处置页</h1>} />
        </Route>
      </Routes>
    </BrowserRouter>,
  );
  await screen.findByRole('heading', { level: 1 });
  return utils;
}

export const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
export const address = () => window.location.pathname + window.location.search;
/** 蓝色原文块 */
export const strip = () => screen.getByRole('region', { name: /^材料 \d+ 的原话$/ });
export const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** 每一处说的「现在选中的是第几条」 */
export function picked() {
  const numberOf = (selector: string) =>
    Number(document.querySelector(selector)?.getAttribute('data-n'));
  return {
    strip: Number(/\d+/.exec(strip().getAttribute('aria-label')!)![0]),
    row: numberOf('.ui-row[aria-current="true"]'),
    map: numberOf('[data-lit="true"]'),
  };
}
