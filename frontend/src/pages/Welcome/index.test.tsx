import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import pending from '../../../../data/lexicon/_pending.example.json';
import lexicon from '../../../../data/lexicon/jargon_v0.json';
import WelcomePage from './index';
import { homeUrl } from '../../utils/homeLink';
import { CASE_STUDY_URL, COPY, REPO_URL, parseMarked, plainText, type Lang } from './content';

function renderPage(url = '/') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <WelcomePage />
    </MemoryRouter>,
  );
}

const source = (container: HTMLElement) => container.querySelector<HTMLElement>('.gt-source')!;
const highlighted = (container: HTMLElement) =>
  Array.from(source(container).querySelectorAll('mark')).map((el) => el.textContent);

describe('WelcomePage', () => {
  it('states what the product does and offers the demo and the source first', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('每条结论，都有出处');
    expect(screen.getByText(/每条结论都附上原文里的依据/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '看我做了什么' })).toHaveAttribute('href', '#author');
    expect(screen.getAllByRole('link', { name: '跑一遍样例' })[0]).toHaveAttribute('href', '/import?demo=1');
    expect(screen.getAllByRole('link', { name: '看源码' })[0]).toHaveAttribute('href', REPO_URL);
    expect(screen.getByRole('link', { name: '设计文档' })).toHaveAttribute('href', CASE_STUDY_URL);
  });

  it('highlights the source sentence of the selected conclusion', () => {
    const { container } = renderPage();
    const conclusions = screen.getAllByRole('radio');

    expect(conclusions).toHaveLength(4);
    expect(conclusions[0]).toBeChecked();
    expect(within(source(container)).getByRole('heading')).toHaveTextContent('材料 3');
    expect(highlighted(container)).toContain('首单体验');

    fireEvent.click(conclusions[1]);
    expect(highlighted(container)).toEqual(['内部学习群', '公开区不方便发内容', '加备用号 wx_****abc']);
    expect(within(source(container)).getByRole('heading')).toHaveTextContent('材料 1');
    expect(source(container)).toHaveTextContent('这边有个内部学习群');
    expect(container.querySelector('[aria-live]')).toHaveTextContent('依据：材料 1');
  });

  it('shows only the selected conclusion, with its level in words', () => {
    renderPage();
    expect(screen.getByRole('heading', { name: '诈骗引流' }).parentElement).toHaveTextContent('高危置信度 95%');
    expect(screen.getByRole('button', { name: '看这 4 处原文依据' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /材料 5/ }));
    expect(screen.getByRole('heading', { name: '诈骗引流' }).parentElement).toHaveTextContent('中危置信度 79%');
    expect(screen.getByRole('button', { name: '看这 3 处原文依据' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '看这 4 处原文依据' })).toBeNull();
  });

  it('lights up the quoted words on request, and starts over with the next conclusion', () => {
    const { container } = renderPage();
    const lit = () => container.querySelector('.gt-stops--traced');

    expect(lit()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '看这 4 处原文依据' }));
    expect(lit()).not.toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /材料 1/ }));
    expect(lit()).toBeNull();
  });

  it('shows no evidence for the planted conclusion', () => {
    const { container } = renderPage();

    fireEvent.click(screen.getByRole('radio', { name: /该团伙已跨平台运营多年/ }));

    expect(highlighted(container)).toEqual([]);
    // 六条材料全部列出来，让人自己核对
    expect(source(container).querySelectorAll('li')).toHaveLength(6);
    expect(screen.getByRole('heading', { name: '没有依据' })).toBeInTheDocument();
    expect(container.querySelector('[aria-live]')).toHaveTextContent('没有一句能支持它');
    expect(screen.getByText(/没有引用有效证据，质检会标出来/).closest('[aria-hidden]')).toBeNull();
    expect(screen.queryByRole('button', { name: /原文依据/ })).toBeNull();
  });

  it('switches to English from the link and from the language control', () => {
    const { unmount } = renderPage('/?lang=en');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Every claimhas a source');
    expect(document.documentElement.lang).toBe('en');
    expect(homeUrl()).toBe('/?lang=en');
    unmount();
    expect(document.documentElement.lang).toBe('zh-CN');
    expect(document.title).toBe(COPY.zh.title);

    renderPage();
    fireEvent.click(screen.getByRole('link', { name: 'EN' }));
    expect(screen.getByRole('link', { name: 'EN' })).toHaveAttribute('aria-current', 'true');
    expect(document.title).toBe(COPY.en.title);
  });

  it('links every navigation entry to a section that exists, the demo or the source', () => {
    const { container } = renderPage();
    const links = within(screen.getByRole('navigation', { name: '主导航' })).getAllByRole('link');
    const targets = links.map((link) => link.getAttribute('href')!);

    expect(targets).toHaveLength(6);
    expect(targets.filter((href) => !href.startsWith('#'))).toEqual(['/import?demo=1', REPO_URL]);
    targets.filter((href) => href.startsWith('#')).forEach((href) => {
      expect(container.querySelector(href)).not.toBeNull();
    });
  });

  it('keeps the section links that were shared before the redesign', () => {
    const { container } = renderPage();
    ['question', 'working', 'time', 'slang', 'product', 'author'].forEach((id) => {
      expect(container.querySelector(`#${id}`)).not.toBeNull();
    });
  });
});

describe.each<Lang>(['zh', 'en'])('home content (%s)', (lang) => {
  const t = COPY[lang];

  it('binds each supported conclusion to marks in exactly the passage it cites', () => {
    t.conclusions.forEach((conclusion, i) => {
      const cited = t.passage
        .map((line, n) => (parseMarked(line).some((seg) => seg.mark === i + 1) ? n + 1 : 0))
        .filter(Boolean);
      expect(cited).toEqual(conclusion.source === null ? [] : [conclusion.source]);
    });
  });

  it('numbers every citation after a phrase that exists in the source', () => {
    t.conclusions.forEach(({ text, source: item }) => {
      const cited = parseMarked(text).flatMap((seg) => seg.mark ?? []);
      if (item === null) {
        expect(cited).toEqual([]);
        return;
      }
      const stops = t.passage[item - 1].split('|');
      stops.forEach((stop) => expect(parseMarked(stop).filter((seg) => seg.mark !== null)).toHaveLength(1));
      expect([...new Set(cited)].sort()).toEqual(stops.map((_, i) => i + 1));
    });
  });

  it('shows the counts the demo run produced', () => {
    const { extract, link, clean, qa } = t.steps;
    expect(extract.groups.reduce((sum, g) => sum + g.items.length, 0)).toBe(21);
    expect(link.lines.reduce((sum, line) => sum + line.arrows.length, 0)).toBe(8);
    link.lines.forEach((line) => expect(line.stops).toHaveLength(line.arrows.length + 1));
    const total = [clean, extract, link, qa].reduce((sum, s) => sum + (s.time === '<1 ms' ? 0 : parseInt(s.time, 10)), 0);
    expect(total).toBe(25);
  });

  // 已经在词库里的词点「通过」会失败，示例里不能有
  it('shows the slang examples of the example queue, none of them in the lexicon yet', () => {
    const known = lexicon.flatMap(({ word, aliases }) => [word, ...aliases]);
    expect(t.slang.map((row) => row.word)).toEqual(pending.map((item) => item.slang));
    t.slang.forEach((row) => expect(known).not.toContain(row.word));
    t.slang.filter((row) => row.verdict === 'merge').forEach((row) => {
      expect(lexicon.some(({ word }) => row.label.includes(word))).toBe(true);
    });
    expect(t.slangLead).toMatch(lang === 'zh' ? /示例/ : /examples/);
  });

  it('leaves no markup in the plain sentences', () => {
    t.passage.forEach((line) => expect(plainText(line)).not.toMatch(/[[\]|]/));
  });
});
