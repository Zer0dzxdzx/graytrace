import { Suspense, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { homeUrl } from '../../utils/homeLink';
import { useAnalysisStore } from '../../store/analysisStore';
import { BrandMark } from '../../components/Marks';

interface NavItem {
  key: string;
  label: string;
  description: string;
}

/** 主流程的五步，有先后，画成一条线。复核和采集不在这条线上，单独放。 */
const FLOW_ITEMS: NavItem[] = [
  { key: '/import', label: '情报导入', description: '导入原始情报' },
  { key: '/clean', label: '合规清洗', description: '脱敏去重' },
  { key: '/link', label: '关系绑定', description: '把实体连成关系' },
  { key: '/dashboard', label: '分析看板', description: '风险实体总览' },
  { key: '/report', label: '研判报告', description: '证据链可信背书' },
];

const EXTRA_ITEMS: NavItem[] = [
  { key: '/review', label: '案件复核', description: '人工确认与复核留痕' },
  { key: '/collectors', label: '采集中心', description: '合规情报源 · 授权采集' },
];

function AppLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const hasResult = useAnalysisStore((s) => Boolean(s.lastResult));
  const lastReportId = useAnalysisStore((s) => s.lastResult?.report?.id);
  const analyzedCount = useAnalysisStore((s) => (s.lastResult ? s.lastInput?.length ?? 0 : 0));
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);

  const current = FLOW_ITEMS.findIndex((item) => pathname.startsWith(item.key));
  /** 白线画到第几步：最后一个有结果的那一步 */
  const filled = lastReportId ? FLOW_ITEMS.length - 1 : hasResult ? FLOW_ITEMS.length - 2 : 0;

  // 手机上点开、收起菜单时，横线直接换成竖线，不从一种排法滑到另一种
  const lastMenu = useRef(menuOpen);
  const menuToggled = lastMenu.current !== menuOpen;
  useEffect(() => {
    lastMenu.current = menuOpen;
  });
  const isDisabled = (item: NavItem) => item.key === '/report' && !lastReportId && !pathname.startsWith('/report');

  function stepClass(item: NavItem, index: number) {
    const offset = index - current;
    // 白线表示这一步已经有结果可看，还没有的画成灰线。在哪一页都是同一个意思
    const ahead = item.key === '/report' ? !lastReportId : !hasResult;
    const place = current < 0 ? '' : { [-1]: ' app-route__step--prev', 0: ' app-route__step--current', 1: ' app-route__step--next' }[offset] ?? '';
    return `app-route__step${place}${ahead ? ' app-route__step--ahead' : ''}`;
  }

  function renderTab(item: NavItem) {
    const active = pathname.startsWith(item.key);
    const disabled = isDisabled(item);
    return (
      <button
        type="button"
        className={`app-header__tab${active ? ' app-header__tab--active' : ''}`}
        onClick={() => {
          setMenuOpen(false);
          if (item.key !== '/report') navigate(item.key);
          else if (lastReportId) navigate(`/report/${lastReportId}`);
        }}
        disabled={disabled}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        title={disabled ? '先运行一次分析，才有报告' : item.description}
      >
        <span className="app-header__tab-label">{item.label}</span>
      </button>
    );
  }

  function closeMenuOnEscape(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !menuOpen) return;
    setMenuOpen(false);
    menuButton.current?.focus();
  }

  return (
    <div className="app-shell">
      {/* 不改地址：地址一变，从案件打开的报告就会丢掉它带来的那份数据 */}
      <a
        className="app-skip"
        href="#main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        跳到正文
      </a>
      <header className="app-header" onKeyDown={closeMenuOnEscape}>
        <div className="app-header__in">
          <Link className="app-header__brand" to={homeUrl()}>
            <BrandMark />
            <span>
              <strong>GrayTrace</strong>
              <span className="app-header__brand-note">黑灰产情报研判</span>
            </span>
          </Link>

          <span className="app-header__status">{analyzedCount > 0 ? `已分析 ${analyzedCount} 条` : '系统就绪'}</span>

          <button
            ref={menuButton}
            type="button"
            className="app-header__menu"
            aria-expanded={menuOpen}
            aria-controls="app-nav"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            菜单
          </button>

          {/* 手机上平时只露出上一步、当前、下一步；点开菜单后同一份导航竖着排全 */}
          <nav id="app-nav" className={`app-nav ${menuOpen ? 'app-nav--open' : 'app-nav--shut'}`} aria-label="核心工作流">
            <ol
              className={`app-route${current < 0 ? ' app-route--off' : ''}${menuToggled ? ' app-route--jump' : ''}`}
              style={{ '--at': current, '--filled': filled } as CSSProperties}
            >
              {FLOW_ITEMS.map((item, index) => (
                <li key={item.key} className={stepClass(item, index)} style={{ '--index': index } as CSSProperties}>{renderTab(item)}</li>
              ))}
              {/* 当前步骤的标记，换步骤时沿着线滑过去 */}
              {current >= 0 ? <li className="app-route__here" aria-hidden="true" /> : null}
            </ol>
            <ul className="app-side">
              {EXTRA_ITEMS.map((item) => <li key={item.key}>{renderTab(item)}</li>)}
            </ul>
          </nav>
        </div>
      </header>

      <main ref={main} id="main" className="app-main" tabIndex={-1}>
        <Suspense fallback={<p className="wb-loading" role="status">正在加载…</p>}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}

export default AppLayout;
