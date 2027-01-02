import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { CaseView } from '../../../case/types';
import mapCss from '../../../components/RelationGraph/map.css?inline';
import type { CaseReport } from './caseReport';
import css from './print.css?inline';
import PrintPage from './PrintPage';

/** 打印用的空白框。挪到屏幕外面；不能用 display: none，那样浏览器不排版。 */
async function openFrame(): Promise<HTMLIFrameElement> {
  const frame = document.createElement('iframe');
  Object.assign(frame.style, {
    position: 'fixed',
    left: '-10000px',
    width: '800px',
    height: '600px',
    border: '0',
  });
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.srcdoc = '<!doctype html><html lang="zh-CN"><body></body></html>';
  const isReady = new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true });
  });
  document.body.append(frame);
  await isReady;
  return frame;
}

/**
 * 在看不见的框里排好报告，再打开打印窗口。name 是存成 PDF 时的文件名。
 * 用 React 画而不是拼 HTML，材料里写了标签也只会当成字印出来。
 */
export async function printReport(name: string, report: CaseReport, view: CaseView): Promise<void> {
  const frame = await openFrame();
  const page = frame.contentWindow!;
  const { document: paper } = page;
  paper.title = name;
  const style = paper.createElement('style');
  style.textContent = mapCss + css;
  paper.head.append(style);

  const root = createRoot(paper.body.appendChild(paper.createElement('div')));
  flushSync(() => root.render(<PrintPage report={report} view={view} />));
  page.addEventListener('afterprint', () => {
    root.unmount();
    frame.remove();
  });
  // 字体没到就打印，会换成别的字体。取不到时照常打印
  await Promise.allSettled([paper.fonts?.load('400 12pt Overpass'), paper.fonts?.ready]);
  page.focus();
  page.print();
}
