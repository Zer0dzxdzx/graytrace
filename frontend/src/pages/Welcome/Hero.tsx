import { Fragment, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowIcon } from '../../components/Marks';
import { canMove, scrollPace, watchScenes } from '../../components/Marks/motion';
import { Cited, Phrases, Quoted } from './text';
import { plainText, type Copy } from './content';
import { draw, type Drawing } from './drawing';
import {
  afterOpening,
  changing,
  createStage,
  failing,
  holdScenes,
  opening,
  shownParts,
  tracing,
  type Parts,
} from './motion';

/** 开场和反例各只放一次：换语言、从工作台回来都不重放，刷新页面才会。 */
let opened = false;
let failed = false;

/** 字体到了、版面排好了、标签页也看得见，才开始。字体太慢就不等了。 */
async function settled() {
  const frame = () => new Promise(requestAnimationFrame);
  await frame();
  await Promise.race([document.fonts?.ready, new Promise((resolve) => setTimeout(resolve, 1500))]);
  await frame();
}

type Picked = Drawing & { picked: number };

function useDrawing(picked: number, found: boolean, traced: number) {
  const map = useRef<HTMLElement>(null);
  const [drawing, setDrawing] = useState<Picked | null>(null);
  const latest = useRef(drawing);
  const parts = useRef<Parts>({});
  const [stage] = useState(createStage);
  const [aside] = useState(createStage);

  // 开场和反例都先停在第一帧，看得见线到哪里结束，才开始走：手机上结论在第一屏下面，要等它滚进来
  useLayoutEffect(() => {
    if (!canMove()) return;
    const root = map.current!;
    const [sign, cross] = ['.gt-end__sign', '.gt-aside__cross'].map(
      (name) => root.querySelector(name)!,
    );
    let left = false;
    let together = false;
    let unwatch = () => {};
    if (!opened)
      stage.play(() => (latest.current ? opening(root, latest.current, together) : []), {
        wait: true,
        over: holdScenes(),
      });
    if (!failed) aside.play(() => (latest.current ? failing(root) : []), { wait: true });

    void settled().then(() => {
      if (left) return;
      unwatch = watchScenes(
        [root, sign, cross],
        (el, cue) => {
          if (el === root && cue === 'over') {
            // 已经滚过去了，或者是带着 #锚点 打开的，就不放了
            opened = true;
            failed = true;
            stage.stop();
            aside.stop();
          }
          if (el === sign && cue === 'over' && sign.getBoundingClientRect().bottom <= 0) {
            // 刷新时停在页面中间，结论已经在上面了：开场也不放，不然下面几节要一直等它
            opened = true;
            stage.stop();
          }
          if (el === root || cue !== 'run') return;
          if (el === sign && !opened) {
            opened = true;
            // 反例的叉也在第一屏里，就跟着开场一起放
            together =
              latest.current!.wide &&
              !failed &&
              cross.getBoundingClientRect().bottom <= window.innerHeight;
            if (together) {
              failed = true;
              aside.stop();
            }
            stage.begin();
          }
          if (el === cross) {
            afterOpening(() => {
              if (left || failed) return;
              failed = true;
              aside.begin();
            });
          }
        },
        { part: 0.9, line: 1 },
      );
    });
    return () => {
      left = true;
      unwatch();
      stage.stop();
      aside.stop();
    };
  }, [stage, aside]);

  useLayoutEffect(() => {
    const root = map.current!;
    const update = () => {
      const next = { ...draw(root, found), picked };
      setDrawing((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    root.querySelectorAll('.gt-source, .gt-end').forEach((el) => observer.observe(el));
    observer.observe(root);
    return () => observer.disconnect();
  }, [picked, found]);

  // 新的线已经在页面里了：换了结论就放换线，只是版面变了就按新位置接着放
  useLayoutEffect(() => {
    if (!drawing) return;
    const before = latest.current;
    latest.current = drawing;
    if (before && before.picked !== drawing.picked && canMove())
      stage.play(() => changing(map.current!, latest.current!, parts.current, before.found));
    else stage.refresh();
    if (drawing.found) aside.refresh();
    else {
      // 选了反例，旁边那一条就收起来了
      failed = true;
      aside.stop();
    }
  }, [stage, aside, drawing]);

  useLayoutEffect(() => {
    if (!traced || !canMove()) return;
    opened = true;
    stage.play(() => tracing(map.current!, latest.current!));
  }, [stage, traced]);

  /** 换结论之前叫一次：记下旧的线现在露出多少。看得见的反例要是还没放，就直接画完，眼睛只看新的线。 */
  const leave = () => {
    const root = map.current!;
    opened = true;
    if (
      root.querySelector('.gt-aside__cross')!.getBoundingClientRect().bottom <= window.innerHeight
    ) {
      failed = true;
      aside.stop();
    }
    parts.current = shownParts(root);
  };

  return { map, drawing, leave };
}

/** 首屏：一条结论顺着线接回原文。换一条结论，两头的内容和线一起换；第 4 条是反例，接不回去。 */
function Hero({ copy: t, children }: { copy: Copy; children: ReactNode }) {
  const [picked, setPicked] = useState(0);
  const [traced, setTraced] = useState(0);
  const conclusion = t.conclusions[picked];
  const { source, level } = conclusion;
  const found = source !== null;
  const { map, drawing, leave } = useDrawing(picked, found, traced);
  const sourceBlock = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLFieldSetElement>(null);
  const pickerTop = useRef<number | null>(null);
  const group = useId();

  const pick = (i: number) => {
    leave();
    pickerTop.current = picker.current!.getBoundingClientRect().top;
    setPicked(i);
    setTraced(0);
  };

  // 手机上原文在选项上面，换一条后高度会变。把页面滚回去，手指下的选项就不会跑掉。
  useLayoutEffect(() => {
    if (pickerTop.current === null) return;
    const moved = picker.current!.getBoundingClientRect().top - pickerTop.current;
    pickerTop.current = null;
    if (moved) window.scrollBy(0, moved);
  }, [picked]);

  const trace = () => {
    setTraced((n) => n + 1);
    sourceBlock.current?.scrollIntoView?.({ block: 'nearest', behavior: scrollPace() });
  };

  const stops = found ? t.passage[source - 1].split('|') : t.passage;
  const { clean, extract, link, qa } = t.steps;

  return (
    <section id="question" className="gt-map" ref={map}>
      <svg className="gt-net" aria-hidden="true">
        {drawing?.lines.map(({ key, kind, d, on }) => {
          const mask = kind === 'fail' ? `${group}${key}` : undefined;
          return (
            <Fragment key={key}>
              {mask && (
                <mask
                  id={mask}
                  maskUnits="userSpaceOnUse"
                  x="-100%"
                  y="-100%"
                  width="300%"
                  height="300%"
                >
                  <path className="gt-line--mask" data-mask={key} d={d} />
                </mask>
              )}
              <path
                className={`gt-line--${kind}${on ? '' : ' gt-line--off'}`}
                data-line={key}
                d={d}
                mask={mask && `url(#${mask})`}
              />
              {key === 'source' && <path className="gt-line--pulse" d={d} />}
            </Fragment>
          );
        })}
        {drawing?.arrows.map(([x, y, angle]) => (
          <path
            key={`${x} ${y}`}
            className="gt-line--arrow"
            d="M-2.5-4.5 2 0l-4.5 4.5"
            transform={`translate(${x} ${y}) rotate(${angle})`}
          />
        ))}
      </svg>

      <div className="gt-say">{children}</div>

      <div className="gt-source" ref={sourceBlock}>
        <div className="gt-source__head">
          <h2 className={`gt-tag${found ? '' : ' gt-tag--plain'}`}>
            {found ? t.sourceTag(source) : t.allTag}
          </h2>
          <p>
            <Phrases text={found ? t.sourceNote : t.allNote} />
          </p>
        </div>
        <ol
          className={`gt-stops${found ? '' : ' gt-stops--all'}${traced ? ' gt-stops--traced' : ''}`}
        >
          {stops.map((text, i) => (
            <li key={text}>
              <i className="gt-ring" aria-hidden="true">
                {i + 1}
              </i>
              {found ? <Quoted text={text.trim()} /> : plainText(text)}
            </li>
          ))}
        </ol>
      </div>

      <ol className="gt-trunk" aria-label={t.stepsLabel}>
        {[clean, extract, link, qa].map((step) => (
          <li key={step.name}>
            <i className="gt-pill" aria-hidden="true" />
            <strong>{step.short}</strong>
            <span>{step.how}</span>
          </li>
        ))}
      </ol>

      <div className="gt-end">
        <div className={`gt-end__sign gt-end__sign--${level ?? 'none'}`}>
          {found ? (
            <i className="gt-terminus" aria-hidden="true" />
          ) : (
            <svg className="gt-terminus" viewBox="0 0 43 43" aria-hidden="true">
              <path d="m10.5 10.5 22 22" />
              <path d="m32.5 10.5-22 22" />
            </svg>
          )}
          <h2>{found ? conclusion.type : t.noBasisTitle}</h2>
          <p>
            <span>{level ? t.levels[level] : t.planted}</span>
            {found && (
              <span>
                {t.confidence} {conclusion.confidence}
              </span>
            )}
          </p>
        </div>
        {/* 四条都占着同一块地方，只显示选中的一条，换的时候下面的版面不会跳 */}
        <div className="gt-end__text">
          {t.conclusions.map((c, i) => (
            <div
              key={c.text}
              className={i === picked ? undefined : 'gt-end__spare'}
              aria-hidden={i !== picked || undefined}
            >
              {c.source === null ? (
                <>
                  <p>
                    <strong>{c.text}</strong>
                  </p>
                  <p>{t.noBasis}</p>
                  <p>{t.qcVerdict}</p>
                </>
              ) : (
                <>
                  <p>
                    <Cited text={c.text} />
                  </p>
                  <button type="button" className="gt-back" onClick={trace}>
                    <ArrowIcon back />
                    {t.back(t.passage[c.source - 1].split('|').length)}
                  </button>
                </>
              )}
            </div>
          ))}
        </div>
        <fieldset className="gt-pick" ref={picker}>
          <legend>{t.pickTitle}</legend>
          <div className="gt-pick__options">
            {t.conclusions.map((c, i) => (
              <label key={c.text}>
                <input type="radio" name={group} checked={picked === i} onChange={() => pick(i)} />
                <span>{c.source === null ? t.planted : t.sourceTag(c.source)}</span>
                <span className="gt-sr">
                  {c.source === null ? c.text : `${c.type}, ${t.levels[c.level!]}`}
                </span>
              </label>
            ))}
          </div>
          <p>{t.pickNote}</p>
        </fieldset>
        <p className="gt-sr" aria-live="polite">
          {found ? t.basis(source) : t.noBasis}
        </p>
      </div>

      <div className="gt-notes">
        <p className="gt-notes__others">{found ? t.othersIn : t.allIn}</p>
        <ul className="gt-notes__ends">
          <li>{conclusion.others}</li>
          {t.relationCounts.map(([name, count]) => (
            <li key={name}>
              <b>{name}</b> {count}
            </li>
          ))}
        </ul>
        <div className="gt-aside" hidden={!found}>
          <svg className="gt-aside__cross" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m2 2 20 20" />
            <path d="M22 2 2 22" />
          </svg>
          <strong>{t.conclusions[3].text}</strong>
          <p>
            <b className="gt-sign">{t.planted}</b>
            <Phrases text={t.plantedNote} />
          </p>
        </div>
      </div>

      {/* 圈着墨时的笔画，平时不显示 */}
      <svg className="gt-net" aria-hidden="true">
        {drawing?.stations.map(({ kind, d, turn, stroke }, i) => (
          <path
            key={i}
            className={`gt-ink${kind === 'end' && level === 'high' ? ' gt-ink--high' : ''}`}
            d={d}
            strokeWidth={stroke}
            transform={`rotate(${turn})`}
          />
        ))}
      </svg>
    </section>
  );
}

export default Hero;
