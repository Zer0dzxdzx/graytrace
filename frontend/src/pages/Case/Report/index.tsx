import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useCase } from '../../../case/useCase';
import { scrollPace } from '../../../components/Marks/motion';
import PageTitle from '../../../components/PageTitle';
import { tidy } from '../../../utils/tidy';
import RecordList from '../shared/RecordList';
import type { CaseRecords } from '../shared/records';
import Article from './Article';
import ReportMap from './ReportMap';
import { caseReport } from './caseReport';
import { findPlace, TOP } from './chapters';
import Details from '../../../components/Details';
import IssueNotes from './IssueNotes';
import MadeBy from './MadeBy';
import ReportSide from './ReportSide';
import type { Timing } from './timing';
import './style.css';

/** 记录先露这么多条 */
const RECORDS_WHEN_FOLDED = 12;

/** 滚到地址里 # 指的那一条。刚打开时直接到，之后滑过去；同一个地址再点一次也要滚。 */
function useAnchor(anchor: string | undefined) {
  const { key } = useLocation();
  const isFirst = useRef(true);
  useEffect(() => {
    const behavior = isFirst.current ? 'auto' : scrollPace();
    isFirst.current = false;
    const place = anchor && document.getElementById(anchor);
    if (!place) return;
    place.scrollIntoView({ behavior, block: 'start' });
    place.focus({ preventScroll: true });
  }, [anchor, key]);
}

function StepTable({ steps }: { steps: Timing['steps'] }) {
  return (
    <table className="ui-table rp-steps">
      <thead>
        <tr>
          <th scope="col">步骤</th>
          <th scope="col">用什么做的</th>
          <th scope="col">用时</th>
        </tr>
      </thead>
      <tbody>
        {steps.map(({ name, method, took }) => (
          <tr key={name}>
            <td>{name}</td>
            <td>{method}</td>
            <td>{took}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Records({ records }: { records: CaseRecords }) {
  const [isOpen, setOpen] = useState(false);
  const { lines, older } = records;
  const isLong = lines.length > RECORDS_WHEN_FOLDED + 1;
  const shown = isLong && !isOpen ? { older, lines: lines.slice(0, RECORDS_WHEN_FOLDED) } : records;
  return (
    <section className="rp-records">
      <h2 className="ui-sub">处理记录</h2>
      <RecordList records={shown} />
      {isLong ? (
        <button
          type="button"
          className="ui-link rp-more"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? '只看开头' : `看全部 ${lines.length} 条`}
        </button>
      ) : null}
    </section>
  );
}

/** 报告：只写确认过的材料，能追到原话和每一次判断。 */
function ReportPage() {
  const { caseId, record, view, isClosed } = useCase();
  const { hash } = useLocation();
  const report = useMemo(() => caseReport(record, view), [record, view]);
  const { anchor, note } = findPlace(view, report.chapters, hash);
  useAnchor(anchor);

  return (
    <div className="ui-desk">
      <div className="ui-page">
        <div className="rp-doc" id={TOP.anchor} tabIndex={-1}>
          <PageTitle
            title={
              <>
                {report.title}
                {report.isDraft ? (
                  <>
                    {' '}
                    <span className="ui-tag rp-draft">草稿</span>
                  </>
                ) : null}
              </>
            }
            closedAt={isClosed ? record.closedAt : undefined}
          />
          <p className="rp-summary">{report.summary}</p>
          {note ? (
            <p className="ui-tip rp-tip" role="status">
              {note}
            </p>
          ) : null}
          {report.warnings.map((warning) => (
            <p key={warning} className="ui-tip rp-tip">
              {warning}
            </p>
          ))}
          <IssueNotes issues={report.topIssues} />
          {report.overviews.map((overview) => (
            <div key={overview.anchor} id={overview.anchor} tabIndex={-1} className="rp-overview">
              {overview.texts.map((text) => (
                <p key={text}>{tidy(text)}</p>
              ))}
              <IssueNotes issues={overview.issues} />
            </div>
          ))}
          {report.items.length > 0 ? <ReportMap view={view} reviewed={report.reviewed} /> : null}
          {report.items.map((item) => (
            <Article key={item.n} caseId={caseId} item={item} />
          ))}
          <Records records={report.records} />
          <footer>
            <MadeBy report={report} />
            {report.timing ? (
              <Details label="看每一步用时">
                <StepTable steps={report.timing.steps} />
              </Details>
            ) : null}
          </footer>
        </div>
      </div>
      <ReportSide report={report} />
    </div>
  );
}

export default ReportPage;
