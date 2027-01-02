import { useEffect } from 'react';
import { useLocation, useMatch } from 'react-router-dom';
import { useStore } from 'zustand';
import { useCaseSession } from '../../case/useCase';
import { isAt, routes } from '../../routes';

/** 每一页在浏览器标签上叫什么 */
function pageName(pathname: string, caseId: string | null): string | undefined {
  const pages = [
    { name: '导入', to: routes.import },
    { name: '核对截图', to: routes.shot },
    { name: '案件', to: routes.cases },
    { name: '黑话词库', to: routes.lexicon },
    { name: '采集来源', to: routes.sources() },
  ];
  const steps = caseId
    ? [
        { name: '研判', to: routes.work(caseId) },
        { name: '处置', to: routes.actions(caseId) },
        { name: '报告', to: routes.report(caseId) },
      ]
    : [];
  return [...pages, ...steps].find(({ to }) => isAt(to, pathname))?.name;
}

/** 浏览器标签上的名字：同时开着几个案件时，看标签就分得清。 */
export function useTabName() {
  const { pathname } = useLocation();
  const caseId = useMatch('/cases/:caseId/*')?.params.caseId ?? null;
  const caseTitle = useStore(useCaseSession(caseId).store, ({ record }) => record?.title);
  const page = pageName(pathname, caseId);
  useEffect(() => {
    document.title = [caseTitle, page, 'GrayTrace'].filter(Boolean).join(' · ');
  }, [caseTitle, page]);
}
