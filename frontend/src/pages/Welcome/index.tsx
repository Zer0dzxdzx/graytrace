import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import graytraceIconUrl from '../../assets/graytrace-icon.svg';
import './Welcome.css';

gsap.registerPlugin(ScrollTrigger);

/* ============================================================
   Watermark
   ============================================================ */

function Watermark() {
  const rowCount = 6;
  const colsPerRow = 5;
  const rows: string[][] = [];
  for (let r = 0; r < rowCount; r++) {
    const row: string[] = [];
    for (let c = 0; c < colsPerRow * 2; c++) {
      row.push('GrayTrace');
    }
    rows.push(row);
  }
  return (
    <div className="welcome-watermark" aria-hidden="true">
      {rows.map((row, ri) => (
        <div
          key={ri}
          className="welcome-watermark__row"
          style={{ paddingLeft: ri % 2 ? '6%' : 0 }}
        >
          {row.map((word, ci) => (
            <span key={ci}>{word}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ============================================================
   Typewriter
   ============================================================ */

const TITLE = "你好，我是 GrayTrace";
const SUBTITLE = "黑灰产情报研判智能体";

function useTypewriter(text: string, startDelay: number, onDone: () => void) {
  const [visible, setVisible] = useState(0);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    const start = setTimeout(() => setStarted(true), startDelay);
    return () => clearTimeout(start);
  }, [startDelay]);

  useEffect(() => {
    if (!started || visible >= text.length) return;
    const delay = 15 + Math.random() * 10;
    const id = setTimeout(() => setVisible((v) => v + 1), delay);
    return () => clearTimeout(id);
  }, [started, visible, text.length]);

  useEffect(() => {
    if (visible >= text.length && started) onDone();
  }, [visible, text.length, started, onDone]);

  const chars = text.split('').map((ch, i) => ({
    ch: ch === ' ' ? ' ' : ch,
    fired: i < visible,
  }));

  return { chars, done: visible >= text.length };
}

function TypewriterTitle({ onDone }: { onDone: () => void }) {
  const { chars, done } = useTypewriter(TITLE, 300, onDone);
  const brandStart = TITLE.indexOf('GrayTrace');

  return (
    <h1 className={`welcome-hero__title${done ? ' welcome-hero__title--done' : ''}`}>
      {brandStart !== -1 ? (
        <>
          {chars.slice(0, brandStart).map((c, i) => (
            <span key={i} className={`welcome-hero__char${c.fired ? ' welcome-hero__char--fired' : ''}`}>
              {c.ch}
            </span>
          ))}
          <span className="brand">
            {chars.slice(brandStart).map((c, i) => (
              <span key={i} className={`welcome-hero__char${c.fired ? ' welcome-hero__char--fired' : ''}`}>
                {c.ch}
              </span>
            ))}
          </span>
        </>
      ) : (
        chars.map((c, i) => (
          <span key={i} className={`welcome-hero__char${c.fired ? ' welcome-hero__char--fired' : ''}`}>
            {c.ch}
          </span>
        ))
      )}
    </h1>
  );
}

function TypewriterSubtitle({ onDone }: { onDone: () => void }) {
  const { chars, done } = useTypewriter(SUBTITLE, 500, onDone);

  return (
    <p className={`welcome-hero__subtitle${done ? ' welcome-hero__subtitle--done' : ''}`}>
      {chars.map((c, i) => (
        <span
          key={i}
          className={`welcome-hero__char${c.fired ? ' welcome-hero__char--fired' : ''}`}
        >
          {c.ch}
        </span>
      ))}
    </p>
  );
}

/* ============================================================
   Parallax Hero Section
   ============================================================ */

function HeroSection() {
  const containerRef = useRef<HTMLDivElement>(null);
  const heroBgRef = useRef<HTMLDivElement>(null);

  useGSAP(() => {
    if (!containerRef.current) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    // Master entrance timeline
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });

    tl.from('.welcome-watermark__row', {
      opacity: 0,
      x: (i) => i % 2 === 0 ? -80 : 80,
      duration: 0.55,
      stagger: 0.07,
    }, 0);

    tl.from('.welcome-nav', {
      y: -28,
      opacity: 0,
      duration: 0.5,
    }, 0.2);

    tl.from('.welcome-hero__title .brand', {
      opacity: 0,
      scale: 0.5,
      duration: 0.6,
      ease: 'back.out(2.2)',
    }, 1.0);

    // Continuous breathing glow on brand after entrance
    tl.to('.welcome-hero__title .brand', {
      textShadow: '0 0 28px rgba(37,99,235,0.75)',
      duration: 0.55,
    }, 2.0);

    tl.to('.welcome-hero__title .brand', {
      textShadow: '0 0 10px rgba(37,99,235,0.22)',
      duration: 0.7,
    }, 2.6);

    tl.call(() => {
      gsap.to('.welcome-hero__title .brand', {
        textShadow: '0 0 28px rgba(37,99,235,0.75)',
        repeat: -1,
        yoyo: true,
        duration: 1.0,
        ease: 'sine.inOut',
      });
    }, undefined, 3.4);

    tl.from('.welcome-hero__subtitle', {
      y: 20,
      opacity: 0,
      duration: 0.5,
    }, 2.5);

    tl.from('.welcome-scroll-hint', {
      y: 14,
      opacity: 0,
      duration: 0.6,
    }, 4.0);

    // 3-layer parallax
    gsap.to(heroBgRef.current, {
      y: window.innerHeight * 0.3,
      ease: 'none',
      scrollTrigger: {
        trigger: containerRef.current,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
      },
    });

    gsap.to('.welcome-watermark__row', {
      y: (i) => (i % 2 === 0 ? 50 : -40) * (i + 1) * 0.15,
      ease: 'none',
      scrollTrigger: {
        trigger: containerRef.current,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
      },
    });

    // Hero content fades out on scroll
    gsap.to('.welcome-hero__content', {
      opacity: 0,
      y: -60,
      ease: 'none',
      scrollTrigger: {
        trigger: containerRef.current,
        start: 'top top',
        end: 'bottom 60%',
        scrub: true,
      },
    });

    // Nav frosted glass on scroll
    const featuresEl = document.querySelector('.welcome-features');
    if (featuresEl) {
      ScrollTrigger.create({
        trigger: featuresEl,
        start: 'top 80px',
        onEnter: () => {
          gsap.to('.welcome-nav', {
            background: 'rgba(255,255,255,0.8)',
            backdropFilter: 'blur(20px)',
            borderBottomColor: 'rgba(37,99,235,0.08)',
            duration: 0.3,
          });
        },
        onLeaveBack: () => {
          gsap.to('.welcome-nav', {
            background: 'transparent',
            backdropFilter: 'blur(0px)',
            borderBottomColor: 'transparent',
            duration: 0.3,
          });
        },
      });
    }
    // Continuous watermark horizontal scroll (GSAP-driven, replaces CSS animation)
    gsap.utils.toArray('.welcome-watermark__row').forEach((row, i) => {
      gsap.to(row as HTMLElement, {
        xPercent: i % 2 ? 50 : -50,
        duration: 18 + i * 3,
        repeat: -1,
        ease: 'none',
        delay: 0.55 + i * 0.07,
      });
    });

    // Scroll hint continuous bounce (GSAP-driven, replaces CSS animation)
    gsap.to('.welcome-scroll-hint', {
      y: 8,
      duration: 1.0,
      repeat: -1,
      yoyo: true,
      ease: 'sine.inOut',
      delay: 4.7,
    });
  }, { scope: containerRef });

  return (
    <section ref={containerRef} className="welcome-section welcome-hero">
      <div ref={heroBgRef} className="welcome-hero__bg" />
      <Watermark />

      <nav className="welcome-nav">
        <div className="welcome-nav__brand">
          <span className="welcome-nav__logo">
            <img src={graytraceIconUrl} alt="GrayTrace 图标" />
          </span>
          <span className="welcome-nav__copy">
            <span className="welcome-nav__name">GrayTrace</span>
            <span className="welcome-nav__subtitle">黑灰产情报 Agent</span>
          </span>
        </div>
      </nav>

      <div className="welcome-hero__content">
        <TypewriterTitle onDone={() => {}} />
        <TypewriterSubtitle onDone={() => {}} />
      </div>

      {/* Scroll hint */}
      <div className="welcome-scroll-hint">
        <span>向下滚动了解更多</span>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 5v14M5 12l7 7 7-7" />
        </svg>
      </div>
    </section>
  );
}

/* ============================================================
   Feature Section
   ============================================================ */

const FEATURES = [
  {
    icon: '\u{1F50D}',
    title: '多源情报摄入',
    desc: '支持黑灰产聊天记录、论坛帖子、交易流水等多源数据导入，自动提取实体并构建关联图谱。',
  },
  {
    icon: '\u{1F4CA}',
    title: '风险分析引擎',
    desc: '5 类风险分类 + 完整证据链溯源。识别诈骗引流、洗钱路径、有组织网络犯罪模式。',
  },
  {
    icon: '\u{1F9E0}',
    title: '大模型驱动研判',
    desc: '基于大语言模型分析非结构化文本，检测欺骗模式，生成结构化情报研判报告。',
  },
];

function FeatureSection() {
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(() => {
    if (!sectionRef.current) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    // Set initial hidden state (avoid gsap.from immediateRender issues)
    gsap.set('.features-title', { y: 60, opacity: 0 });
    gsap.set('.feature-card', { y: 80, opacity: 0 });

    // Section title reveal
    gsap.to('.features-title', {
      y: 0,
      opacity: 1,
      duration: 0.8,
      ease: 'power3.out',
      scrollTrigger: {
        trigger: '.features-title',
        start: 'top 75%',
        toggleActions: 'play none none reverse',
      },
    });

    // Feature cards stagger reveal
    gsap.to('.feature-card', {
      y: 0,
      opacity: 1,
      duration: 0.7,
      stagger: 0.14,
      ease: 'back.out(1.5)',
      scrollTrigger: {
        trigger: '.features-grid',
        start: 'top 75%',
        toggleActions: 'play none none reverse',
      },
    });
  }, { scope: sectionRef });

  return (
    <section ref={sectionRef} className="welcome-section welcome-features">
      <h2 className="features-title">为什么选择 <span className="brand">GrayTrace</span></h2>
      <div className="features-grid">
        {FEATURES.map((f, i) => (
          <div key={i} className="feature-card">
            <span className="feature-card__icon">{f.icon}</span>
            <h3 className="feature-card__title">{f.title}</h3>
            <p className="feature-card__desc">{f.desc}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ============================================================
   Stats Section
   ============================================================ */

function StatsSection() {
  const sectionRef = useRef<HTMLElement>(null);

  useGSAP(() => {
    if (!sectionRef.current) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    gsap.set('.stat-item', { y: 40, opacity: 0 });

    ScrollTrigger.create({
      trigger: sectionRef.current,
      start: 'top 70%',
      once: true,
      onEnter: () => {
        document.querySelectorAll('.stat-item__num').forEach((el) => {
          const elm = el as HTMLElement;
          const target = parseInt(elm.dataset.target || '0', 10);
          const suffix = elm.dataset.suffix || '';
          const proxy = { val: 0 };
          gsap.to(proxy, {
            val: target,
            duration: 1.8,
            snap: { val: 1 },
            ease: 'power2.out',
            onUpdate: () => {
              elm.textContent = String(Math.round(proxy.val)) + suffix;
            },
          });
        });
        gsap.to('.stat-item', {
          y: 0,
          opacity: 1,
          duration: 0.5,
          stagger: 0.18,
          ease: 'back.out(1.4)',
        });
      },
    });
  }, { scope: sectionRef });

  return (
    <section ref={sectionRef} className="welcome-section welcome-stats">
      <div className="stats-row">
        <div className="stat-item">
          <span className="stat-item__num" data-target="5">5</span>
          <span className="stat-item__label">风险类别</span>
        </div>
        <div className="stat-item">
          <span className="stat-item__num" data-target="4">4</span>
          <span className="stat-item__label">Pipeline Agents</span>
        </div>
        <div className="stat-item">
          <span className="stat-item__num" data-target="100" data-suffix="%">100%</span>
          <span className="stat-item__label">证据支撑</span>
        </div>
      </div>
    </section>
  );
}

/* ============================================================
   CTA Section
   ============================================================ */

function CTASection() {
  const sectionRef = useRef<HTMLElement>(null);
  const navigate = useNavigate();

  useGSAP(() => {
    if (!sectionRef.current) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    gsap.set('.cta-content, .welcome-enter-btn', { y: 50, opacity: 0 });

    ScrollTrigger.create({
      trigger: sectionRef.current,
      start: 'top 72%',
      once: true,
      onEnter: () => {
        gsap.timeline()
          .to('.cta-content', { y: 0, opacity: 1, duration: 0.55 })
          .to('.welcome-enter-btn', { y: 0, opacity: 1, duration: 0.45 }, '-=0.1');

        gsap.to('.welcome-enter-btn', {
          boxShadow: '0 18px 44px rgba(37,99,235,0.42)',
          repeat: -1,
          yoyo: true,
          duration: 1.6,
          delay: 1.5,
        });
      },
    });
  }, { scope: sectionRef });

  function handleEnter() {
    navigate('/import');
  }

  return (
    <section ref={sectionRef} className="welcome-section welcome-cta">
      <div className="cta-content">
        <h2 className="cta-title">开始分析</h2>
        <p className="cta-desc">
          上传情报数据，让 GrayTrace 自动挖掘隐藏的关联模式与风险线索。
        </p>
        <button
          type="button"
          className="welcome-enter-btn cta-btn"
          onClick={handleEnter}
        >
          进入系统
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <path d="M5 12h14M12 5l7 7-7 7" />
          </svg>
        </button>
        <p className="cta-disclaimer">安全团队内部工具 · 演示数据已脱敏</p>
      </div>
    </section>
  );
}

/* ============================================================
   WelcomePage
   ============================================================ */

function WelcomePage() {
  return (
    <div className="welcome-page">
      <HeroSection />
      <FeatureSection />
      <StatsSection />
      <CTASection />
    </div>
  );
}

export default WelcomePage;
