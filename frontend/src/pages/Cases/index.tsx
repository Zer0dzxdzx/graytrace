import './style.css';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { CaseListItem } from '../../api/cases';
import { useCases, type CaseList } from '../../case/useCases';
import { useRun } from '../../case/useCreateCase';
import { FAILED } from '../../case/words';
import EmptyPage from '../../components/EmptyPage';
import ErrorStrip from '../../components/ErrorStrip';
import Icon from '../../components/Icon';
import LoadingPage from '../../components/LoadingPage';
import PageTitle from '../../components/PageTitle';
import SearchBox from '../../components/SearchBox';
import Segmented from '../../components/Segmented';
import { DRAFT_ID, notice, routes } from '../../routes';
import { useAnalysisStore } from '../../store/analysisStore';
import CaseRow from './CaseRow';
import NextCase from './NextCase';
import { useFirstToDo } from './useFirstToDo';

/** 服务器最多给每个人存这么多 */
const MAX_CASES = 50;
/** 超过这么多才需要筛选和搜索 */
const FEW_CASES = 10;

type Scope = 'unfinished' | 'all';

const SCOPES: Array<{ value: Scope; label: string }> = [
  { value: 'unfinished', label: '未结案' },
  { value: 'all', label: '全部' },
];

type Count = 'suspiciousCount' | 'openCount' | 'openHighCount' | 'failedCount' | 'missedCount';
const sum = (cases: CaseListItem[], key: Count) =>
  cases.reduce((total, item) => total + item[key], 0);

/** 标题就是现在的情况。没发现风险的材料可能没人看过，所以只说风险判完了，不说都判完了。 */
function headline(cases: CaseListItem[]): string {
  const open = sum(cases, 'openCount');
  const high = sum(cases, 'openHighCount');
  if (open > 0) return `还有 ${open} 条没处理${high > 0 ? `，其中高危 ${high} 条` : ''}`;
  const unclosed = cases.filter(({ status }) => status !== 'closed');
  if (unclosed.length === 0) return '都结案了';
  const failed = sum(unclosed, 'failedCount');
  const risky = sum(cases, 'suspiciousCount') + sum(cases, 'missedCount');
  const judged = risky > 0 ? '风险都判完了' : '没发现风险';
  return `${failed > 0 ? `有 ${failed} 条${FAILED}` : judged}，还有 ${unclosed.length} 个没结案`;
}

function matches({ title, topRisk }: CaseListItem, query: string): boolean {
  return `${title}\n${topRisk?.quoteMasked ?? ''}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}

/** 还不在列表里的那一批：正在分析、没分析成、没存上。别让人找不着。 */
function NotListed() {
  const run = useRun();
  const hasDraft = useAnalysisStore((state) => state.draft !== null);
  const batch =
    run.phase === 'running'
      ? { text: `正在分析 ${run.items.length} 条材料，好了会自己出现在下面。`, to: run.page }
      : run.phase === 'failed'
        ? { text: '刚才那批没分析成。', to: run.page }
        : hasDraft
          ? { text: '刚分析的那批没存上，不在下面。', to: routes.work(DRAFT_ID) }
          : null;
  if (!batch) return null;
  return (
    <p className="ui-tip cases-batch" role="status">
      {batch.text}
      <Link className="ui-link" to={batch.to}>
        去看看
      </Link>
    </p>
  );
}

/** 接着做哪个：还有高危没判的先来，都没有就是最近动过的那个。 */
const nextCase = (cases: CaseListItem[]) =>
  cases.find(({ openHighCount }) => openHighCount > 0) ??
  cases.find(({ openCount }) => openCount > 0);

function CaseTable({ cases, rename, remove }: Omit<CaseList, 'cases'> & { cases: CaseListItem[] }) {
  const navigate = useNavigate();
  const [scope, setScope] = useState<Scope>('unfinished');
  const [query, setQuery] = useState('');
  const table = useRef<HTMLDivElement>(null);
  const next = nextCase(cases);
  const first = useFirstToDo(next?.id ?? null);
  const isMany = cases.length > FEW_CASES;
  const shown = isMany
    ? cases.filter((item) => (scope === 'all' || item.status !== 'closed') && matches(item, query))
    : cases;

  async function removeAndSay({ id, title }: CaseListItem) {
    await remove(id);
    navigate(routes.cases, { replace: true, state: notice(`「${title}」删掉了。`) });
    table.current?.focus({ preventScroll: true });
  }

  return (
    <div className="ui-page">
      <div className="ui-headrow">
        <PageTitle title={headline(cases)} />
        <Link className="ui-btn" to={routes.import}>
          <Icon name="plus" />
          新建案件
        </Link>
      </div>
      {cases.length >= MAX_CASES ? (
        <p className="ui-tip cases-full">存满 {MAX_CASES} 个了，先删几个，才能存新的。</p>
      ) : null}
      {next ? <NextCase item={next} first={first} /> : null}
      {isMany ? (
        <div className="ui-tools cases-bar">
          <Segmented label="看哪些案件" options={SCOPES} value={scope} onChange={setScope} />
          <SearchBox label="找案件名字、原话" value={query} onChange={setQuery} />
        </div>
      ) : null}
      <div ref={table} className="cases-table" tabIndex={-1}>
        <table className="ui-table">
          <thead>
            <tr>
              <th>案件</th>
              <th>最高风险</th>
              <th>材料</th>
              <th>进度</th>
              <th>最近改动</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => (
              <CaseRow
                key={item.id}
                item={item}
                shownAbove={item.id === next?.id ? first?.message.n : undefined}
                onRename={(title) => rename(item.id, title)}
                onDelete={() => removeAndSay(item)}
              />
            ))}
          </tbody>
        </table>
        {shown.length === 0 ? (
          <p className="ui-none" role="status">
            {query.trim() ? '没有找到。' : '没有未结案的案件。'}
          </p>
        ) : null}
      </div>
      <p className="ui-hint cases-limit">最多存 {MAX_CASES} 个案件，7 天没动过的会自动删掉。</p>
    </div>
  );
}

function CasesPage() {
  const { cases, ...rest } = useCases();
  const { problem, isLoading, reload } = rest;

  if (!cases && !problem) return <LoadingPage title="案件">正在加载…</LoadingPage>;
  return (
    <>
      {problem ? (
        <ErrorStrip
          title={cases ? '没能刷新，看到的是之前的内容。' : '案件列表没有读出来。'}
          onRetry={reload}
          isRetrying={isLoading}
        >
          {problem}
        </ErrorStrip>
      ) : null}
      <NotListed />
      {cases ? null : (
        <div className="ui-page">
          <PageTitle title="案件" />
        </div>
      )}
      {cases && cases.length > 0 ? <CaseTable cases={cases} {...rest} /> : null}
      {cases?.length === 0 ? (
        <EmptyPage
          title="还没有案件"
          actions={
            <>
              <Link className="ui-btn ui-btn--fill" to={routes.import}>
                去导入
              </Link>
              <Link className="ui-btn" to={routes.demo}>
                用样例试试
              </Link>
            </>
          }
        >
          导入一批材料，分析完会自动存成案件。
        </EmptyPage>
      ) : null}
    </>
  );
}

export default CasesPage;
