import './style.css';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  getCollectorItems,
  getCollectorSources,
  listCollectorRuns,
  type CollectorItem,
  type CollectorRun,
  type CollectorSources,
} from '../../api/collectors';
import { useCreateCase, type Batch as CaseBatch } from '../../case/useCreateCase';
import ErrorStrip from '../../components/ErrorStrip';
import Icon from '../../components/Icon';
import LoadingPage from '../../components/LoadingPage';
import PageTitle from '../../components/PageTitle';
import Zone from '../../components/Zone';
import { routes } from '../../routes';
import Running from '../../components/Running';
import Batch from './Batch';
import { isDemo, isReadOnly, sortRuns, summaryOf, wordsOf } from './sources';
import { useRead } from './useRead';

const readAll = async () => {
  const [sources, runs] = await Promise.all([getCollectorSources(), listCollectorRuns()]);
  return { sources, runs: sortRuns(runs) };
};
const readItems = async (date: string) => (date ? getCollectorItems(date) : []);

/** 每条都带上是哪一批的第几条，以后能找回来。 */
const toCaseBatch = (date: string, items: CollectorItem[]): CaseBatch => ({
  items: items.map(({ content, sourceType, createdAt }, i) => ({
    content,
    sourceType,
    createdAt,
    origin: `${date} 批次第 ${i + 1} 条`,
  })),
});

function SourceGrid({ sources: { authorized, publicOsint } }: { sources: CollectorSources }) {
  const all = [...authorized, ...publicOsint].map((source) => ({
    key: source.key,
    ...wordsOf(source),
  }));
  const closed = all.filter(({ needsConsent }) => needsConsent);
  const open = all.filter(({ needsConsent }) => !needsConsent);
  return (
    <>
      <PageTitle
        title="采集来源"
        facts={[
          { n: closed.length, unit: '个要授权' },
          { n: open.length, unit: '个公开' },
        ]}
      />
      <p className="ui-lead src-lead">
        <span>只收授权或公开的内容。</span>
        <span>采集在后台手动跑，这里看结果、挑一批来分析。</span>
        <span>「要授权」指聊天记录的主人或平台要先同意。</span>
      </p>
      <ul className="src-grid">
        {[...closed, ...open].map(({ key, name, about, needsConsent }) => (
          <li key={key}>
            <b>{name}</b>
            <small>{needsConsent ? '要授权' : '公开'}</small>
            <span>{about}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** 分析失败以后左栏变回原样，手机上这句话可能滚到了外面。 */
function StartProblem({ children }: { children: string }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    line.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <p ref={line} className="src-problem" role="alert">
      <b>刚才没分析成。</b>
      {children}
    </p>
  );
}

interface FootProps {
  run: CollectorRun;
  items: CollectorItem[] | null;
  canAnalyze: boolean;
  isBusy: boolean;
  problem?: string;
  onStart: (batch: CaseBatch) => void;
}

/** 右栏底部：能分析的给按钮，不能的说为什么。 */
function Foot({ run: { date }, items, canAnalyze, isBusy, problem, onStart }: FootProps) {
  if (!canAnalyze) return <p className="ui-zone__note">这批只有标题、网址和摘要，不用分析。</p>;
  if (!items?.length) return null;
  return (
    <>
      {problem ? <StartProblem>{problem}</StartProblem> : null}
      <button
        type="button"
        className="ui-btn ui-btn--fill"
        disabled={isBusy}
        onClick={() => onStart(toCaseBatch(date, items))}
      >
        {isBusy ? (
          '正在分析…'
        ) : (
          <>
            分析这 {items.length} 条<Icon name="right" />
          </>
        )}
      </button>
    </>
  );
}

function SourcesDesk({ sources, runs }: { sources: CollectorSources; runs: CollectorRun[] }) {
  const [search] = useSearchParams();
  const asked = search.get('date');
  const run = runs.find(({ date }) => date === asked) ?? runs.at(0);
  const { data: items, problem, isLoading, retry } = useRead(readItems, run?.date);
  const { running, isBusy, failed, start } = useCreateCase();
  const isRunning = running !== null;
  useEffect(() => {
    // 手机上按钮在下面，进度在最上面
    if (isRunning) window.scrollTo(0, 0);
  }, [isRunning]);
  const isPublic = run ? isReadOnly(run, sources) : true;

  return (
    <>
      {asked && run?.date !== asked ? (
        <p className="ui-tip" role="status">
          没有 {asked} 这一批，看看别的。
        </p>
      ) : null}
      <div className="ui-desk">
        {running ? (
          <Running {...running} />
        ) : (
          <section className="ui-stage src-stage">
            <SourceGrid sources={sources} />
            {run ? <Batch run={run} items={items} isReadOnly={isPublic} /> : null}
            {problem ? (
              <ErrorStrip title="这一批没有读出来。" onRetry={retry} isRetrying={isLoading}>
                {problem}
              </ErrorStrip>
            ) : null}
            {run && !items && !problem ? (
              <p className="src-loading" role="status">
                正在加载…
              </p>
            ) : null}
          </section>
        )}
        <Zone
          title={run ? '采集批次' : '还没有采集过'}
          foot={
            run ? (
              <Foot
                run={run}
                items={items}
                canAnalyze={!isPublic}
                isBusy={isBusy}
                problem={failed?.problem}
                onStart={(batch) => void start(batch)}
              />
            ) : (
              <>
                <p className="ui-zone__note">
                  在后台跑一次采集，结果就会列在这里。想先看看流程，可以用样例。
                </p>
                <Link className="ui-btn" to={routes.demo}>
                  用样例试试
                </Link>
              </>
            )
          }
        >
          {run ? (
            <ol>
              {runs.map((item) => (
                <li key={item.date}>
                  <Link
                    className="ui-row ui-row--plain"
                    to={routes.sources(item.date)}
                    replace
                    aria-current={item === run}
                  >
                    <b>
                      {item.date}
                      {isDemo(item.date) ? ' 演示批次' : ''}
                    </b>
                    <span className="ui-row__state is-waiting">{item.itemCount} 条</span>
                    <em>{summaryOf(item)}</em>
                  </Link>
                </li>
              ))}
            </ol>
          ) : null}
        </Zone>
      </div>
    </>
  );
}

function SourcesPage() {
  const { data, problem, isLoading, retry } = useRead(readAll);
  if (data) return <SourcesDesk {...data} />;
  if (!problem)
    return (
      <LoadingPage hasZone title="采集来源">
        正在加载…
      </LoadingPage>
    );
  return (
    <>
      <ErrorStrip title="采集来源没有读出来。" onRetry={retry} isRetrying={isLoading}>
        {problem}
      </ErrorStrip>
      <div className="ui-page">
        <PageTitle title="采集来源" />
      </div>
    </>
  );
}

export default SourcesPage;
