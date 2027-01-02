import { matchPath } from 'react-router-dom';

/** 分析成功但没存上的那次，只在本标签页里 */
export const DRAFT_ID = 'draft';

interface WorkOptions {
  /** 选中的材料编号 */
  m?: number;
  view?: 'list';
}

function withQuery(path: string, query: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined) search.set(key, String(value));
  return search.size > 0 ? `${path}?${search}` : path;
}

const casePath = (caseId: string) => `/cases/${encodeURIComponent(caseId)}`;

/** 工作台的全部地址。页面里不手写地址，都从这里取。 */
export const routes = {
  import: '/import',
  /** 打开就跑一遍样例 */
  demo: '/import?demo=1',
  shot: '/import/shot',
  cases: '/cases',
  work: (caseId: string, { m, view }: WorkOptions = {}) => withQuery(casePath(caseId), { m, view }),
  actions: (caseId: string) => `${casePath(caseId)}/actions`,
  /** anchor 是报告里的章节，比如 section-003 */
  report: (caseId: string, anchor?: string) =>
    `${casePath(caseId)}/report${anchor ? `#${anchor}` : ''}`,
  lexicon: '/lexicon',
  /** date 是采集批次：2026-06-07 */
  sources: (date?: string) => withQuery('/sources', { date }),
};

/** 现在是不是正好在这一页。path 是 routes 里不带查询的地址；地址末尾多一个斜杠也算。 */
export function isAt(path: string, pathname: string): boolean {
  return matchPath(path, pathname) !== null;
}

/** 跳转时带上这个，新页面顶上会显示这句话：navigate(routes.cases, { state: notice('……') })。 */
export function notice(text: string): { notice: string } {
  return { notice: text };
}
