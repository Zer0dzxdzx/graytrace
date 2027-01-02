import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useMatch } from 'react-router-dom';
import { useStore } from 'zustand';
import type { CaseState } from '../../case/sync';
import { useCaseSession } from '../../case/useCase';
import { BrandMark } from '../../components/Marks';
import { isAt, routes } from '../../routes';
import { useAnalysisStore } from '../../store/analysisStore';
import { homeUrl } from '../../utils/homeLink';
import { refreshNewWords, useNewWords } from './newWords';

/** 白线走到第几站：没有案件在导入，还有没判的在研判，判完了通到报告。 */
function reachedStop({ record, view }: CaseState): number {
  const isJudged = record?.status === 'closed' || view?.counts.open === 0;
  return isJudged ? 3 : 1;
}

/** 顶栏跟着哪个案件：打开的那个；在别的页面上，是最近打开过的那个。 */
function useHeaderCase() {
  const inPath = useMatch('/cases/:caseId/*')?.params.caseId;
  const recent = useAnalysisStore((state) => state.currentCaseId);
  const caseId = inPath ?? recent;
  const session = useCaseSession(caseId);
  const state = useStore(session.store);
  useEffect(() => {
    // 刷新网页以后，不在案件页上也要知道判完没有
    if (session.store.getState().load === 'loading') session.load();
  }, [session]);
  return { caseId: state.load === 'missing' ? null : caseId, state };
}

interface StopProps {
  name: string;
  /** 没有地址就是还去不了 */
  to?: string;
  isHere: boolean;
  /** 白线还没走到 */
  isAhead: boolean;
}

function Stop({ name, to, isHere, isAhead }: StopProps) {
  const className = `app-stop${isAhead ? ' app-stop--ahead' : ''}`;
  const label = <span>{name}</span>;
  return to ? (
    <Link className={className} to={to} aria-current={isHere ? 'step' : undefined}>
      {label}
    </Link>
  ) : (
    <span className={className} role="link" aria-disabled="true">
      {label}
    </span>
  );
}

/** 一个案件的四站。正在导入新的一批时，后面三站属于上一个案件，所以都不亮。 */
function CaseLine() {
  const { pathname } = useLocation();
  const { caseId: known, state } = useHeaderCase();
  const isImporting = pathname.startsWith(routes.import);
  const caseId = isImporting ? null : known;
  const reached = caseId === null ? 0 : reachedStop(state);

  const stops = [
    { name: '导入', to: routes.import },
    { name: '研判', to: caseId === null ? undefined : routes.work(caseId) },
    { name: '处置', to: caseId === null ? undefined : routes.actions(caseId) },
    { name: '报告', to: caseId === null ? undefined : routes.report(caseId) },
  ];
  const here = isImporting
    ? 0
    : stops.findIndex(({ to }) => to !== undefined && isAt(to, pathname));
  return (
    <nav
      className="app-line"
      style={{ '--reached': reached / 3 } as CSSProperties}
      aria-label="这个案件"
    >
      {stops.map((stop, i) => (
        <Stop key={stop.name} {...stop} isHere={i === here} isAhead={i > reached} />
      ))}
    </nav>
  );
}

function PageLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <NavLink to={to} end>
      {children}
    </NavLink>
  );
}

function PageLinks() {
  const count = useNewWords((state) => state.count);
  useEffect(() => void refreshNewWords(), []);
  return (
    <nav className="app-links" aria-label="其他页面">
      <PageLink to={routes.cases}>
        <span>案件</span>
      </PageLink>
      <PageLink to={routes.lexicon}>
        <span>
          <span className="app-links__long">黑话</span>词库
        </span>
        {count > 0 ? <b>{count} 个新词</b> : null}
      </PageLink>
      <PageLink to={routes.sources()}>
        <span>
          采集<span className="app-links__long">来源</span>
        </span>
      </PageLink>
    </nav>
  );
}

function Header() {
  return (
    <header className="app-head">
      <Link className="app-brand" to={homeUrl()}>
        <BrandMark />
        <span>
          GrayTrace<small>黑灰产情报研判</small>
        </span>
      </Link>
      <CaseLine />
      <PageLinks />
    </header>
  );
}

export default Header;
