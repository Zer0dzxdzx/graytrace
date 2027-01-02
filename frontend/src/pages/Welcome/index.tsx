import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowIcon, BrandMark } from '../../components/Marks';
import { rememberHome } from '../../utils/homeLink';
import { ImportPage, WorkPage, Workbench } from '../lazy';
import Hero from './Hero';
import Slang from './Slang';
import Steps from './Steps';
import { Phrases } from './text';
import { playScenes } from './motion';
import { CASE_STUDY_URL, COPY, REPO_URL, type Lang } from './content';
import './Welcome.css';

const DEMO_PATH = '/import?demo=1';
/** 产品图在页面上有多宽，浏览器按它挑清楚够用的那张。 */
const SHOT_WIDTH = '(min-width: 1720px) 1608px, 93vw';
const SECTION_IDS = ['working', 'product', 'slang', 'author'] as const;

function useLang(): Lang {
  const [params] = useSearchParams();
  return params.get('lang') === 'en' ? 'en' : 'zh';
}

/** 当前滚动到哪一节，用来标出顶栏里对应的链接。 */
function useActiveSection(): string {
  const [active, setActive] = useState('');
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(entry.target.id);
        });
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    document.querySelectorAll('.gt-home section[id]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  return active;
}

/** 鼠标移到按钮上时就开始下载工作台，点下去能更快打开。跑完要看的研判页也一起下载，但不等它。 */
function preloadWorkbench() {
  WorkPage.preload().catch(() => undefined);
  return Promise.all([Workbench.preload(), ImportPage.preload()]).catch(() => undefined);
}

/**
 * 按下去就一直显示「正在打开」，工作台下载完马上过去，不多等。
 * 下载失败也过去，由那边的整页提示说明并重试。新标签页打开之类的点法交给浏览器。
 */
function DemoLink({ className, children }: { className?: string; children: ReactNode }) {
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const open = (event: MouseEvent) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (pending) return;
    setPending(true);
    void preloadWorkbench().then(() => here.current && navigate(DEMO_PATH));
  };

  return (
    <Link
      className={className}
      to={DEMO_PATH}
      aria-busy={pending || undefined}
      onClick={open}
      onPointerEnter={preloadWorkbench}
      onFocus={preloadWorkbench}
    >
      {children}
    </Link>
  );
}

const OutLink = ({
  className,
  href,
  children,
}: {
  className?: string;
  href: string;
  children: ReactNode;
}) => (
  <a className={className} href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

const Lines = ({ of }: { of: string[] }) => (
  <>
    {of.map((line) => (
      <span key={line}>{line}</span>
    ))}
  </>
);

function WelcomePage() {
  const lang = useLang();
  const t = COPY[lang];
  const active = useActiveSection();
  const main = useRef<HTMLElement>(null);

  useEffect(() => {
    document.title = t.title;
    document.documentElement.lang = t.htmlLang;
    rememberHome(lang === 'en' ? '/?lang=en' : '/');
    return () => {
      document.title = COPY.zh.title;
      document.documentElement.lang = COPY.zh.htmlLang;
    };
  }, [t, lang]);

  useEffect(() => playScenes(main.current!), [lang]);

  const run = (
    <DemoLink className="gt-btn gt-btn--fill">
      {t.run}
      <ArrowIcon />
    </DemoLink>
  );

  return (
    <div className="gt-home" lang={t.htmlLang}>
      <a className="gt-skip" href="#question">
        {t.skip}
      </a>

      <header className="gt-band gt-top">
        <div className="gt-band__in">
          <Link className="gt-brand" to={lang === 'en' ? '/?lang=en' : '/'}>
            <span aria-hidden="true">
              <BrandMark />
            </span>
            GrayTrace
          </Link>
          <nav className="gt-nav" aria-label={t.navLabel}>
            <DemoLink>{t.nav.demo}</DemoLink>
            {SECTION_IDS.map((id) => (
              <a key={id} href={`#${id}`} aria-current={active === id ? 'true' : undefined}>
                {t.nav[id]}
              </a>
            ))}
            <OutLink href={REPO_URL}>{t.nav.code}</OutLink>
          </nav>
          <div className="gt-lang" role="group" aria-label={t.langLabel}>
            <Link
              to="/"
              replace
              preventScrollReset
              aria-current={lang === 'zh' ? 'true' : undefined}
              lang="zh-CN"
            >
              中
            </Link>
            <Link
              to="/?lang=en"
              replace
              preventScrollReset
              aria-current={lang === 'en' ? 'true' : undefined}
              lang="en"
            >
              EN
            </Link>
          </div>
        </div>
      </header>

      <main ref={main}>
        <Hero key={lang} copy={t}>
          <h1>
            <Lines of={t.h1} />
          </h1>
          <p className="gt-lead">{t.lead}</p>
          <p className="gt-role">
            <b>{t.role}</b>
            <span>
              {t.roleTeam}
              <a href="#author">{t.roleLink}</a>
            </span>
          </p>
          <p className="gt-actions">
            {run}
            <OutLink className="gt-btn" href={REPO_URL}>
              {t.code}
            </OutLink>
          </p>
          {t.runNote && <p className="gt-note">{t.runNote}</p>}
        </Hero>

        <section id="working" className="gt-section">
          <div className="gt-intro" id="time">
            <h2>
              <Lines of={t.workingTitle} />
            </h2>
            <p>
              <Phrases text={t.workingLead} />
            </p>
          </div>
          <div className="gt-why">
            {t.why.map(([title, text]) => (
              <div key={title}>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
          <Steps copy={t} />
          <div className="gt-report">
            <span className="gt-rail" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </span>
            <div className="gt-step__text">
              <h3>{t.reportTitle}</h3>
              <p className="gt-step__time">
                <Phrases text={t.reportCount} />
              </p>
            </div>
            <div className="gt-report__open">
              <p>
                <Phrases text={t.reportText} />
              </p>
              <DemoLink className="gt-btn">
                {t.reportOpen}
                <ArrowIcon />
              </DemoLink>
            </div>
          </div>
        </section>

        <section id="product" className="gt-section gt-section--zone">
          <div className="gt-intro">
            <h2>
              <Lines of={t.realTitle} />
            </h2>
            <p>
              <Phrases text={t.realLead} />
            </p>
          </div>
          <figure className="gt-shot">
            <figcaption>
              <b>{t.graphCaption[0]}</b> {t.graphCaption[1]}
            </figcaption>
            <picture>
              <source
                media="(max-width: 599px)"
                srcSet="/home/graph-phone.webp"
                width="900"
                height="1302"
              />
              <img
                src="/home/graph.webp"
                srcSet="/home/graph.webp 1800w, /home/graph-2700.webp 2700w"
                sizes={SHOT_WIDTH}
                alt={t.graphAlt}
                width="1800"
                height="843"
                loading="lazy"
                decoding="async"
              />
            </picture>
          </figure>
          <figure className="gt-shot">
            <figcaption>
              <b>{t.reportCaption[0]}</b> {t.reportCaption[1]}
            </figcaption>
            <picture>
              <source
                media="(max-width: 599px)"
                srcSet="/home/report-phone.webp"
                width="900"
                height="1698"
              />
              <img
                src="/home/report.webp"
                srcSet="/home/report.webp 1800w, /home/report-2700.webp 2700w"
                sizes={SHOT_WIDTH}
                alt={t.reportAlt}
                width="1800"
                height="882"
                loading="lazy"
                decoding="async"
              />
            </picture>
          </figure>
        </section>

        <section id="slang" className="gt-section">
          <div className="gt-intro">
            <h2>
              <Lines of={t.slangTitle} />
            </h2>
            <p>
              <Phrases text={t.slangLead} />
            </p>
          </div>
          <Slang copy={t} />
        </section>

        <section id="author" className="gt-section">
          <div className="gt-intro">
            <h2>
              <Lines of={t.whoTitle} />
            </h2>
            <p>
              <Phrases text={t.whoLead} />
            </p>
          </div>
          <ul className="gt-mine">
            {t.mine.map((w) => (
              <li key={w.name}>
                <h3>{w.name}</h3>
                <p>
                  <Phrases text={w.text} />
                </p>
                <OutLink href={`${REPO_URL}/tree/main/${w.path}`}>{w.path}</OutLink>
              </li>
            ))}
          </ul>
          <div className="gt-facts">
            <div>
              <h3>{t.teamTitle}</h3>
              <ul>
                {t.team.map((line) => (
                  <li key={line}>
                    <Phrases text={line} />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>{t.checkTitle}</h3>
              <ul>
                {t.check.map(([fact, detail]) => (
                  <li key={fact}>
                    <b>{fact}</b>
                    <Phrases text={detail} />
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3>{t.limitsTitle}</h3>
              <ul>
                {t.limits.map((line) => (
                  <li key={line}>
                    <Phrases text={line} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="gt-band gt-close">
        <div className="gt-band__in">
          <div>
            <h2>{t.endTitle}</h2>
            <p>
              <Phrases text={t.endLead} />
            </p>
          </div>
          <p className="gt-actions">
            {run}
            <OutLink className="gt-btn" href={REPO_URL}>
              {t.code}
            </OutLink>
            <OutLink className="gt-btn" href={CASE_STUDY_URL}>
              {t.doc}
            </OutLink>
          </p>
          <p className="gt-stack">{t.stack}</p>
        </div>
      </footer>
    </div>
  );
}

export default WelcomePage;
