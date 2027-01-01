import { lazy, useState, type ComponentType } from 'react';

/**
 * 和 lazy 一样用到才下载。不同的是：已经下载好的页面直接画出来，不会先闪一下「正在加载」。
 * 提前下载用 preload()。
 */
function page(load: () => Promise<{ default: ComponentType }>) {
  let ready: ComponentType | undefined;
  const preload = () => load().then((module) => {
    ready = module.default;
    return module;
  });
  const Later = lazy(preload);
  function Page() {
    const [Now] = useState(() => ready);
    return Now ? <Now /> : <Later />;
  }
  return Object.assign(Page, { preload });
}

// 工作台连同 Ant Design 都按需加载，首页不为它付下载成本。
export const Workbench = page(() => import('../Workbench'));
export const CollectorsPage = page(() => import('./Collectors'));
export const ImportPage = page(() => import('./Import'));
export const DashboardPage = page(() => import('./Dashboard'));
export const ReviewPage = page(() => import('./Review'));
export const ReportPage = page(() => import('./Report'));
export const CleanAgentPage = page(() => import('./CleanAgent'));
export const LinkAgentPage = page(() => import('./LinkAgent'));
