import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { keepAmounts } from '../../utils/amounts';
import { formatTime } from '../../utils/time';
import { CrossIcon } from '../Marks';
import { play, scrollPace, SHIFT } from '../Marks/motion';
import { markText, type SourceQuote } from './quotes';

interface SourceStripProps {
  /** 选中内容的原文，用 quotesFor() 生成。一个实体可能出自好几条材料 */
  quotes: SourceQuote[];
  /** 原文下面的一行理由：<><b>诈骗引流，高危，95%。</b>说明……</> */
  why?: ReactNode;
  /** 用户点选之后设为 true：手机上原文会从屏幕底部升起。电脑上不起作用 */
  open: boolean;
  onClose: () => void;
  /** 还没选中内容，或选中的内容没有原文时显示的话 */
  empty?: string;
}

/**
 * 选中内容的原文，依据标成白底黑字。
 * 电脑上滚到哪里都看得见（贴住窗口顶部或底部）；手机上平时排在页面里，点选后变成底部面板。
 */
function SourceStrip({ quotes, why, open, onClose, empty = '选一条结论、实体或材料，这里显示它的原文。' }: SourceStripProps) {
  const frame = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  /** 手机上底部面板还在屏幕上。关掉以后它要滑下去，所以比 open 晚一点变成 false */
  const [raised, setRaised] = useState(open);
  if (open && !raised) setRaised(true);

  // 变成底部面板后，页面里原来的位置要留着，否则下面的内容会突然上移
  useLayoutEffect(() => {
    if (open) frame.current!.style.setProperty('--source-height', `${strip.current!.offsetHeight}px`);
  }, [open, quotes, why]);

  // 手机上：从屏幕底部升起，关掉时滑下去。中途再点，就从半路接着走
  const slide = useRef<Animation | null>(null);
  const wasOpen = useRef(open);
  useLayoutEffect(() => {
    if (wasOpen.current === open) return;
    wasOpen.current = open;
    const element = strip.current!;
    const style = getComputedStyle(element);
    const halfway = slide.current?.playState === 'running' ? style.transform : null;
    const next = style.position !== 'fixed' ? null : open
      ? play(element, { transform: [halfway ?? 'translateY(100%)', 'translateY(0)'] }, 250, { fill: 'both' })
      : play(element, { transform: [halfway ?? 'translateY(0)', 'translateY(100%)'] }, 180, { easing: SHIFT, fill: 'both' });
    slide.current?.cancel();
    slide.current = next;
    if (next) {
      next.onfinish = () => {
        if (!open) flushSync(() => setRaised(false));
        next.cancel();
      };
    } else if (!open) setRaised(false);
  }, [open]);

  // 刚点的，或者刚按下回车的是哪一项。iPhone 上点按钮不会得到焦点，所以不看焦点，自己记
  const tapped = useRef<Element | null>(null);
  useEffect(() => {
    const note = ({ target }: Event) => {
      tapped.current = target instanceof Element ? target.closest('button, a, [role="button"]') : null;
    };
    document.addEventListener('click', note, true);
    document.addEventListener('keydown', note, true);
    return () => {
      document.removeEventListener('click', note, true);
      document.removeEventListener('keydown', note, true);
    };
  }, []);

  // 换了一项，句子立刻换好，依据的白底再从左往右刷出来
  const evidence = quotes.map(({ key, marks }) => [key, ...marks].join()).join();
  const lastEvidence = useRef(evidence);
  useLayoutEffect(() => {
    if (lastEvidence.current === evidence) return;
    lastEvidence.current = evidence;
    strip.current!.querySelectorAll('mark').forEach((mark) => {
      mark.getAnimations?.().forEach((old) => old.cancel());
      // 面板正在升起，等它露出来再刷。没刷到之前，字和旁边的一样是白的
      const delay = slide.current?.playState === 'running' ? 180 : 0;
      play(mark, { backgroundSize: ['0% 100%', '100% 100%'] }, 200, { delay, fill: 'backwards' });
      if (delay) play(mark, { color: ['#fff', '#fff'] }, delay);
    });
  }, [evidence]);

  // 手机上，点的那一项会被升起的面板盖住时，页面跟着往上推，让它露在面板上面
  useLayoutEffect(() => {
    const element = strip.current!;
    if (!open || getComputedStyle(element).position !== 'fixed') return;
    const item = tapped.current;
    if (!item || element.contains(item)) return;
    const { top, bottom } = item.getBoundingClientRect();
    const covered = Math.min(bottom + 12 - (window.innerHeight - element.offsetHeight), top - 12);
    if (covered > 0) window.scrollBy({ top: covered, behavior: scrollPace() });
  }, [open, evidence]);

  // 换了一项就从头看起；原文太长、第一处依据在下面看不见时，滚到它上面一点。只动蓝条自己的滚动条，页面不跟着动。
  // 手机上变成底部面板以后矮了很多，要重新算一次
  useLayoutEffect(() => {
    const box = scroller.current!;
    const start = box.getBoundingClientRect().top - box.scrollTop;
    const mark = box.querySelector('mark')?.getBoundingClientRect();
    box.scrollTop = mark && mark.bottom - start > box.clientHeight ? mark.top - start - 48 : 0;
  }, [evidence, raised]);

  useEffect(() => {
    if (open && !strip.current?.contains(document.activeElement)) opener.current = document.activeElement;
  }, [open, quotes]);

  const close = useCallback(() => {
    // 关闭按钮会消失。焦点在它上面时，还给刚才点的那一项
    const target = strip.current?.contains(document.activeElement) ? opener.current : null;
    onClose();
    if (target instanceof HTMLElement || target instanceof SVGElement) target.focus({ preventScroll: true });
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
    };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [open, close]);

  // 一共超过 160 字就改用正文字号，免得一条原文占满屏幕
  const isLong = quotes.reduce((total, quote) => total + quote.text.length, 0) > 160;

  return (
    <div ref={frame} className={`wb-source${raised ? ' wb-source--open' : ''}`}>
      <section ref={strip} className="wb-source__strip" aria-label="原文">
        <div ref={scroller} className={`wb-source__scroll${isLong ? ' wb-source__scroll--long' : ''}`} aria-live="polite">
          {quotes.length === 0 ? <p className="wb-source__empty">{empty}</p> : null}
          {quotes.map((quote) => (
            <Fragment key={quote.key}>
              <div className="wb-source__from">
                <span className="wb-source__label">{quote.label}</span>
                {quote.time ? <time dateTime={quote.time}>{formatTime(quote.time)}</time> : null}
              </div>
              <p className="wb-source__text">
                {markText(keepAmounts(quote.text), quote.marks.map(keepAmounts)).map((piece, i) => (piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text))}
              </p>
            </Fragment>
          ))}
          {why ? <p className="wb-source__why">{why}</p> : null}
        </div>
        <button type="button" className="wb-source__close" aria-label="关闭原文" onClick={close}>
          <CrossIcon size={20} />
        </button>
      </section>
    </div>
  );
}

export default SourceStrip;
