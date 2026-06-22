import { useEffect, useState } from 'react';
import { Layout, Typography } from 'antd';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAnalysisStore } from '../../store/analysisStore';
import graytraceIconUrl from '../../assets/graytrace-icon.svg';

const { Header, Content } = Layout;

function isActive(pathname: string, routeKey: string): boolean {
  return pathname.startsWith(routeKey);
}

const navItems = [
  { key: '/import', label: '情报导入', description: '导入原始情报' },
  { key: '/clean', label: 'Agent 清洗', description: '脱敏去噪' },
  { key: '/link', label: '证据绑定', description: '关联聚类' },
  { key: '/dashboard', label: '分析看板', description: '风险实体总览' },
  { key: '/report', label: '研判报告', description: '证据链可信背书' },
  { key: '/review', label: '案件复核', description: '人工确认与复核留痕' },
  { key: '/collectors', label: '采集中心', description: '合规情报源 · 授权采集' },
];

const navSections = [
  { title: '工作区', itemKeys: ['/import', '/clean', '/link', '/dashboard', '/report', '/review', '/collectors'] },
];

/* ── Inline SVG icons (lucide-style, 18px, stroke-width 1.8) ── */

function IconAntenna() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 12a3 3 0 100-6 3 3 0 000 6z" />
      <path d="M12 12v9" />
      <path d="M8 21h8" />
      <path d="M5 9a7 7 0 0114 0" />
      <path d="M2 9a10 10 0 0120 0" />
    </svg>
  );
}

function IconUpload() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </svg>
  );
}

function IconChart() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 20V10" />
      <path d="M18 20V4" />
      <path d="M6 20v-4" />
    </svg>
  );
}

function IconFile() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function IconShield() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

function IconLink() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
    </svg>
  );
}

const navIconMap: Record<string, React.ReactNode> = {
  '/collectors': <IconAntenna />,
  '/import': <IconUpload />,
  '/clean': <IconShield />,
  '/link': <IconLink />,
  '/dashboard': <IconChart />,
  '/review': <IconShield />,
  '/report': <IconFile />,
};

const ROUTE_COLORS: Record<string, { accent: string; bg: string }> = {
  '/import':     { accent: '#2563eb', bg: '#eff6ff' },
  '/clean':      { accent: '#0891b2', bg: '#ecfeff' },
  '/link':       { accent: '#ea580c', bg: '#fff7ed' },
  '/dashboard':  { accent: '#e11d48', bg: '#fff1f2' },
  '/report':     { accent: '#7c3aed', bg: '#f5f3ff' },
  '/review':     { accent: '#16a34a', bg: '#f0fdf4' },
  '/collectors': { accent: '#2563eb', bg: '#eff6ff' },
};

function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const lastReportId = useAnalysisStore((s) => s.lastResult?.report?.id);

  const activeRouteKey = navItems.find((item) => isActive(location.pathname, item.key))?.key;
  const activeColor = activeRouteKey ? ROUTE_COLORS[activeRouteKey] : null;

  const timeStr =
    now.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }) +
    ' ' +
    now.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function handleNavClick(key: string) {
    if (key === '/report' && lastReportId) {
      navigate(`/report/${lastReportId}`);
    } else if (key !== '/report') {
      navigate(key);
    }
  }

  return (
    <Layout className="app-shell">
      <Header className="app-header">
        <div className="app-header__brand">
          <span className="sidebar-logo-icon app-header__logo">
            <img
              className="graytrace-mark"
              src={graytraceIconUrl}
              alt="GrayTrace 图标"
            />
          </span>
          <span className="app-header__brand-copy">
            <strong>GrayTrace</strong>
            <span>黑灰产情报 Agent</span>
          </span>
        </div>

        <nav className="app-header__tabs" aria-label="核心工作流">
          {navSections.map((section, si) => (
            <span key={section.title} style={{ display: 'contents' }}>
              {si > 0 && <span className="app-header__tabs-separator" aria-hidden="true" />}
              {section.itemKeys.map((itemKey) => {
                const item = navItems.find((n) => n.key === itemKey);
                if (!item) return null;

                const active = isActive(location.pathname, item.key);
                const disabled = item.key === '/report' && !lastReportId && !active;

                const accentStyle = active && activeColor
                  ? { color: activeColor.accent, borderBottomColor: activeColor.accent, background: activeColor.bg }
                  : undefined;

                return (
                  <button
                    type="button"
                    key={item.key}
                    className={`app-header__tab${active ? ' app-header__tab--active' : ''}`}
                    style={accentStyle}
                    onClick={() => handleNavClick(item.key)}
                    disabled={disabled}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    title={item.description}
                  >
                    <span className="app-header__tab-icon">{navIconMap[item.key]}</span>
                    <span className="app-header__tab-label">{item.label}</span>
                  </button>
                );
              })}
            </span>
          ))}
        </nav>

        <div className="app-header__tools">
          <div className="app-header__status">
            <span className="app-header__status-dot" />
            <span className="app-header__status-label">系统就绪</span>
          </div>
          <div className="app-header__time">
            <span>北京时间</span>
            <Typography.Text className="app-header__clock">{timeStr}</Typography.Text>
          </div>
        </div>
      </Header>

      <Layout className="app-shell__body">
        <Content className="p2i-premium-surface">
          <div className="workspace-panel">
            <Outlet />
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}

export default AppLayout;
