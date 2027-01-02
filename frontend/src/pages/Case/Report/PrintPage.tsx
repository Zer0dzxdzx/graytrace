import type { CaseView } from '../../../case/types';
import RiskTag from '../../../components/RiskTag';
import { entityTypeLabel } from '../../../constants/entities';
import { tidy } from '../../../utils/tidy';
import { needsOriginal, numbersOf, toCheck, type PlanRow } from '../shared/disposalPlan';
import RecordList from '../shared/RecordList';
import { Facts } from './Article';
import { DrawnMap } from './ReportMap';
import type { CaseReport, ReportItem } from './caseReport';
import IssueNotes from './IssueNotes';
import MadeBy from './MadeBy';
import { qualityWords } from './quality';

/** A4 去掉左右页边以后的宽度，96 像素一英寸 */
const PAPER_WIDTH = 656;

function PrintItem({
  item: { n, level, kind, texts, quote, facts, confidence, issues },
}: {
  item: ReportItem;
}) {
  return (
    <article>
      <h3>
        <span>材料 {n}</span>
        {level ? <RiskTag level={level} /> : null}
        {kind}
      </h3>
      {texts.map((text) => (
        <p key={text}>{tidy(text)}</p>
      ))}
      <blockquote>{tidy(quote)}</blockquote>
      <IssueNotes issues={issues} />
      <Facts
        facts={confidence ? [...facts, { name: '系统给的可信度', lines: [confidence] }] : facts}
      />
    </article>
  );
}

function PrintPlan({ plan }: { plan: PlanRow[] }) {
  const objects = toCheck(plan);
  const unclear = needsOriginal(plan);
  return (
    <>
      {objects.length > 0 ? (
        <section>
          <h2>要交出去的</h2>
          <table>
            <thead>
              <tr>
                <th>对象</th>
                <th>做什么</th>
                <th>为什么</th>
                <th>出自</th>
              </tr>
            </thead>
            <tbody>
              {objects.map(({ entity, action, reason, messages }) => (
                <tr key={entity.id}>
                  <td>
                    <b>{entity.name}</b> <small>{entityTypeLabel(entity.type)}</small>
                  </td>
                  <td>
                    <b>{action}</b>
                  </td>
                  <td>{reason}</td>
                  <td>{numbersOf(messages)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
      {unclear.length > 0 ? (
        <section>
          <h2>要看原文的</h2>
          <table>
            <tbody>
              {unclear.map(({ message, entity, why }) => (
                <tr key={`${message.n} ${entity.id}`}>
                  <td>材料 {message.n}</td>
                  <td>
                    <b>{entity.name}</b>
                  </td>
                  <td>{why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </>
  );
}

/** 打印和存成 PDF 的那份。内容和页面一样，折叠的都打开，再加上处置清单。 */
function PrintPage({ report, view }: { report: CaseReport; view: CaseView }) {
  const {
    title,
    isDraft,
    summary,
    tally,
    notes,
    overviews,
    items,
    issues,
    issuesOutside,
    topIssues,
    warnings,
  } = report;
  const failed = issues.filter(({ isHint }) => !isHint);
  const quality = qualityWords(failed, issuesOutside);
  return (
    <main>
      <h1>
        {title}
        {isDraft ? '（草稿）' : ''}
      </h1>
      <p className="summary">{summary}</p>
      <dl className="tally">
        {tally.map(({ name, n }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {[...notes, ...warnings].map((note) => (
        <p key={note} className="note">
          {note}
        </p>
      ))}
      {report.source ? (
        <p className="note">
          质检：{quality.result}
          {failed.length > 0
            ? `，在${[...new Set(failed.map(({ name }) => name))].join('、')}`
            : ''}
          。{quality.outside}
        </p>
      ) : null}
      <IssueNotes issues={topIssues} />
      {overviews.map(({ anchor, texts, issues: own }) => (
        <div key={anchor}>
          {texts.map((text) => (
            <p key={text}>{tidy(text)}</p>
          ))}
          <IssueNotes issues={own} />
        </div>
      ))}
      {items.length > 0 ? (
        <DrawnMap view={view} reviewed={report.reviewed} width={PAPER_WIDTH} />
      ) : null}
      {items.length > 0 ? (
        <section>
          <h2>确认的风险</h2>
          {items.map((item) => (
            <PrintItem key={item.n} item={item} />
          ))}
        </section>
      ) : null}
      <PrintPlan plan={report.plan} />
      <section>
        <h2>处理记录</h2>
        <RecordList records={report.records} />
      </section>
      <MadeBy report={report} hasFullId />
    </main>
  );
}

export default PrintPage;
