import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import SourceStrip from './index';
import { fakeMotion } from '../Marks/fakeMotion';
import { markText, quotesFor } from './quotes';
import type { AnalysisRunResult } from '../../api/analyze';

const createdAt = '2026-01-01T00:00:00Z';
const result: Pick<AnalysisRunResult, 'cleanIntels' | 'evidenceItems' | 'entities'> = {
  cleanIntels: [
    { id: 'c1', rawIntelId: 'r1', cleanTextMasked: '内部学习群，加 wx_****abc。', redactionStatus: 'redacted', piiFlags: [] },
    { id: 'c2', rawIntelId: 'r2', cleanTextMasked: '老师带着做首单体验，先加 wx_****teach31。', redactionStatus: 'redacted', piiFlags: [] },
  ],
  evidenceItems: [
    { id: 'e2', sourceIntelId: 'c2', quoteMasked: '老师带着做首单体验', evidenceType: 'source_quote', createdAt },
    { id: 'e3', sourceIntelId: 'c2', quoteMasked: '先加 wx_****teach31', evidenceType: 'source_quote', createdAt },
    { id: 'e1', sourceIntelId: 'r1', quoteMasked: '内部学习群', evidenceType: 'source_quote', createdAt },
    { id: 'e9', sourceIntelId: 'gone', quoteMasked: '找不到整条材料', evidenceType: 'source_quote', createdAt },
  ],
  entities: [
    { id: 'n1', type: 'slang', valueMasked: '老师带', confidence: 0.8, evidenceIds: ['e2'] },
    { id: 'n2', type: 'account', valueMasked: 'wx_****teach31', confidence: 0.9, evidenceIds: ['e3'] },
  ],
};

const marked = (text: string, marks: string[]) => markText(text, marks).filter((piece) => piece.marked).map((piece) => piece.text);

describe('markText', () => {
  it('marks every occurrence, merges overlaps and ignores phrases that are not there', () => {
    expect(marked('加群，进群', ['群'])).toEqual(['群', '群']);
    expect(marked('公开区不方便细讲', ['公开区不方便', '不方便细讲'])).toEqual(['公开区不方便细讲']);
    expect(marked('公开区', ['', '没有'])).toEqual([]);
    expect(markText('先加微信', ['加']).map((piece) => piece.text).join('')).toBe('先加微信');
  });
});

describe('quotesFor', () => {
  it('finds the whole message, numbers it by position and marks the entities behind the evidence', () => {
    expect(quotesFor(result, ['e2', 'e3'])).toEqual([
      { key: 'c2', label: '材料 2', text: '老师带着做首单体验，先加 wx_****teach31。', marks: ['老师带', 'wx_****teach31'] },
    ]);
  });

  it('orders several messages by number and accepts explicit phrases', () => {
    const quotes = quotesFor(result, ['e2', 'e1'], ['加']);
    expect(quotes.map((quote) => quote.label)).toEqual(['材料 1', '材料 2']);
    expect(quotes[0].marks).toEqual(['加']);
  });

  it('falls back to the excerpt when no entity or no message is found', () => {
    expect(quotesFor(result, ['e1'])[0].marks).toEqual(['内部学习群']);
    expect(quotesFor(result, ['e9'])).toEqual([{ key: 'gone', label: '证据摘录', text: '找不到整条材料', marks: ['找不到整条材料'] }]);
    expect(quotesFor(result, [])).toEqual([]);
  });
});

describe('SourceStrip', () => {
  it('shows the message with its evidence marked and the reason below', () => {
    const { container } = render(<SourceStrip quotes={quotesFor(result, ['e2', 'e3'])} why="诈骗引流，高危" open={false} onClose={() => undefined} />);

    expect(screen.getByText('材料 2')).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('mark'), (mark) => mark.textContent)).toEqual(['老师带', 'wx_****teach31']);
    expect(screen.getByText('诈骗引流，高危')).toBeInTheDocument();
  });

  it('tells the reader what to do when nothing is picked', () => {
    render(<SourceStrip quotes={[]} open={false} onClose={() => undefined} />);
    expect(screen.getByText(/选一条结论、实体或材料/)).toBeInTheDocument();
  });

  it('does not move the focus when Escape is pressed somewhere else on the page', () => {
    const quotes = quotesFor(result, ['e1']);
    const page = (open: boolean) => (
      <>
        <button type="button">结论 1</button>
        <input aria-label="搜索" />
        <SourceStrip quotes={quotes} open={open} onClose={() => undefined} />
      </>
    );
    const { rerender } = render(page(false));
    screen.getByRole('button', { name: '结论 1' }).focus();
    rerender(page(true));

    screen.getByLabelText('搜索').focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByLabelText('搜索')).toHaveFocus();
  });

  it('closes by button or Escape and gives the focus back to what was picked', () => {
    const onClose = vi.fn();
    const strip = (open: boolean) => (
      <>
        <button type="button">结论 1</button>
        <SourceStrip quotes={quotesFor(result, ['e1'])} open={open} onClose={onClose} />
      </>
    );
    const { rerender } = render(strip(false));
    const opener = screen.getByRole('button', { name: '结论 1' });
    opener.focus();
    rerender(strip(true));

    screen.getByRole('button', { name: '关闭原文' }).focus();
    fireEvent.click(screen.getByRole('button', { name: '关闭原文' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(opener).toHaveFocus();

    screen.getByRole('button', { name: '关闭原文' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(opener).toHaveFocus();
  });

  it('starts at the top, but scrolls itself to the first mark when that is further down', () => {
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300);
    let markTop = 0;
    // 蓝条顶边在屏幕 500 的位置，字跟着它的滚动条走
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const scrolled = document.querySelector('.wb-source__scroll')!.scrollTop;
      return this.tagName === 'MARK' ? new DOMRect(0, 500 + markTop - scrolled, 80, 24) : new DOMRect(0, 500, 800, 300);
    });
    const strip = (marks: string[]) => <SourceStrip quotes={[{ key: 'c1', label: '材料 1', text: '会议通知，老师带单，加群', marks }]} open={false} onClose={() => undefined} />;
    const { container, rerender } = render(strip(['会议']));
    const box = container.querySelector('.wb-source__scroll')!;
    expect(box.scrollTop).toBe(0);
    markTop = 520;
    rerender(strip(['加群']));
    expect(box.scrollTop).toBe(520 - 48);
    // 同一条材料里的另一处依据
    markTop = 400;
    rerender(strip(['老师带']));
    expect(box.scrollTop).toBe(400 - 48);
    markTop = 30;
    rerender(strip(['会议']));
    expect(box.scrollTop).toBe(0);
    vi.restoreAllMocks();
  });

  it('does not let an amount break between number and unit, and still marks it', () => {
    const { container } = render(<SourceStrip quotes={[{ key: 'c1', label: '材料 1', text: '总流水 80000 元，先加我', marks: ['80000 元'] }]} open={false} onClose={() => undefined} />);
    expect(container.querySelector('mark')!.textContent).toBe('80000\u00a0元');
  });

  it('shows when each message was sent, next to its number', () => {
    const [first, second] = quotesFor(result, ['e1', 'e2']);
    render(<SourceStrip quotes={[{ ...first, time: '2026-05-21T09:10:00.000Z' }, second]} open={false} onClose={() => {}} />);
    const times = screen.getByRole('region', { name: '原文' }).querySelectorAll('time');
    expect(times).toHaveLength(1);
    expect(times[0]).toHaveAttribute('datetime', '2026-05-21T09:10:00.000Z');
    expect(times[0].closest('div')).toHaveTextContent(/^材料 1\s*2026-05-21/);
  });
});

describe('SourceStrip motion', () => {
  let motion: ReturnType<typeof fakeMotion>;
  afterEach(() => motion.remove());

  const strip = (ids: string[], open = false) => <SourceStrip quotes={quotesFor(result, ids)} open={open} onClose={() => undefined} />;
  const wipes = () => motion.running().filter(({ element }) => element.tagName === 'MARK' && element.isConnected).map(({ element }) => element.textContent);
  /** 手机上才是贴在屏幕底部的面板 */
  const onPhone = (container: HTMLElement) => {
    container.querySelector<HTMLElement>('.wb-source__strip')!.style.position = 'fixed';
  };

  it('changes the sentence at once and wipes in only the marks of the last pick', () => {
    motion = fakeMotion();
    const { rerender } = render(strip(['e2']));
    expect(motion.played).toHaveLength(0);
    rerender(strip(['e1']));
    expect(screen.getByText('材料 1')).toBeInTheDocument();
    rerender(strip(['e2', 'e3']));
    expect(screen.getByText('材料 2')).toBeInTheDocument();
    expect(wipes()).toEqual(['老师带', 'wx_****teach31']);
    const before = motion.played.length;
    rerender(strip(['e2', 'e3']));
    expect(motion.played).toHaveLength(before);
  });

  it('stays on screen until the phone sheet has slid away, and can be opened again half way', () => {
    motion = fakeMotion();
    const { container, rerender } = render(strip(['e1']));
    onPhone(container);
    rerender(strip(['e1'], true));
    expect(motion.running()[0]).toMatchObject({ timing: { duration: 250 } });
    motion.finish();
    expect(container.firstElementChild).toHaveClass('wb-source--open');

    rerender(strip(['e1']));
    expect(motion.running()[0]).toMatchObject({ timing: { duration: 180 } });
    expect(container.firstElementChild).toHaveClass('wb-source--open');
    rerender(strip(['e1'], true));
    expect(motion.running()).toHaveLength(1);
    motion.finish();
    expect(container.firstElementChild).toHaveClass('wb-source--open');

    rerender(strip(['e1']));
    motion.finish();
    expect(container.firstElementChild).not.toHaveClass('wb-source--open');
  });

  it('waits for the rising sheet before it wipes in the marks', () => {
    motion = fakeMotion();
    const { container, rerender } = render(strip(['e2']));
    onPhone(container);
    rerender(strip(['e1'], true));
    const delays = () => motion.running().filter(({ element, frames }) => element.tagName === 'MARK' && 'backgroundSize' in frames).map(({ timing }) => timing.delay);
    expect(delays()).toEqual([180]);
    motion.finish();
    rerender(strip(['e2', 'e3'], true));
    expect(delays()).toEqual([0, 0]);
  });

  it('moves the page up when the sheet would cover what was picked, and only then', () => {
    motion = fakeMotion();
    let bottom = 700;
    const scrolled = vi.spyOn(window, 'scrollBy').mockImplementation(() => undefined);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, bottom - 44, 300, 44));
    const page = (ids: string[], open: boolean) => <><button type="button">结论 1</button>{strip(ids, open)}</>;
    const { container, rerender } = render(page(['e1'], false));
    onPhone(container);
    // iPhone 上点按钮，焦点不会过去
    fireEvent.click(screen.getByRole('button', { name: '结论 1' }));
    rerender(page(['e1'], true));
    // 屏幕高 768，面板高 300，中间留 12
    expect(scrolled).toHaveBeenCalledWith({ top: 700 + 12 - (768 - 300), behavior: 'smooth' });

    bottom = 400;
    rerender(page(['e2'], true));
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it('opens, closes and changes at once under reduced motion', () => {
    motion = fakeMotion({ reduced: true });
    const { container, rerender } = render(strip(['e1']));
    onPhone(container);
    rerender(strip(['e2'], true));
    expect(container.firstElementChild).toHaveClass('wb-source--open');
    rerender(strip(['e2']));
    expect(container.firstElementChild).not.toHaveClass('wb-source--open');
    expect(motion.played).toHaveLength(0);
  });
});
