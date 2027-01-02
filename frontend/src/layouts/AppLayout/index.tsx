import './style.css';
import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Header from './Header';
import { useTabName } from './useTabName';

/** 换页时带过来的一句话，见 routes.ts 的 notice()。只说一次：刷新、再回到这一页时不再出现。 */
function useNotice(): string | null {
  const state: unknown = useLocation().state;
  const notice =
    state && typeof state === 'object' && 'notice' in state && typeof state.notice === 'string'
      ? state.notice
      : null;
  useEffect(() => {
    // usr 是 react-router 放 state 的地方。直接改浏览器的记录，眼前这一页不会重画
    if (notice) window.history.replaceState({ ...window.history.state, usr: null }, '');
  }, [notice]);
  return notice;
}

/** 工作台的外框：黑色顶栏，下面是各页。 */
function AppLayout() {
  const notice = useNotice();
  useTabName();
  const main = useRef<HTMLElement>(null);
  return (
    <div className="ui-app">
      {/* 不改地址：地址里的 # 是报告的章节 */}
      <a
        className="app-skiplink"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        跳到正文
      </a>
      <Header />
      <main ref={main} id="main" className="ui-main" tabIndex={-1}>
        {notice ? (
          <p className="ui-tip" role="status">
            {notice}
          </p>
        ) : null}
        <Suspense
          fallback={
            <div className="ui-page">
              <p className="ui-loading" role="status">
                正在加载…
              </p>
            </div>
          }
        >
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

export default AppLayout;
