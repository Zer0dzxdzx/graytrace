import { useState } from 'react';
import { Link } from 'react-router-dom';
import CaseToast from '../../../case/CaseToast';
import type { CaseView } from '../../../case/types';
import { useCase } from '../../../case/useCase';
import DoneButton from '../../../components/DoneButton';
import ErrorStrip from '../../../components/ErrorStrip';
import Icon from '../../../components/Icon';
import Zone from '../../../components/Zone';
import { routes } from '../../../routes';
import { download } from '../../../utils/download';
import NextStep from '../shared/NextStep';
import type { CaseReport } from './caseReport';
import { printReport } from './printReport';
import { qualityWords } from './quality';
import { toMarkdown } from './toMarkdown';

/** 质检一行，点了跳到出问题的那一条。 */
function QualityLine({
  caseId,
  report: { source, issues, issuesOutside },
}: {
  caseId: string;
  report: CaseReport;
}) {
  if (!source) return null;
  const failed = issues.filter(({ isHint }) => !isHint);
  const places = [...new Map(failed.map(({ anchor, name }) => [anchor, name]))];
  const words = qualityWords(failed, issuesOutside);
  return (
    <div className="rp-quality">
      {failed.length === 0 ? (
        <p>
          <Icon name="tick" />
          质检：{words.result}
        </p>
      ) : (
        <p>
          质检：{words.result}，在
          {places.map(([anchor, name]) => (
            <Link key={anchor} replace className="ui-link" to={routes.report(caseId, anchor)}>
              {name}
            </Link>
          ))}
        </p>
      )}
      {words.outside ? <p className="ui-hint">{words.outside}</p> : null}
    </div>
  );
}

/** 导出点开是两种：PDF 走打印窗口，Markdown 直接下载。都在本机生成。 */
function Exports({ report, view }: { report: CaseReport; view: CaseView }) {
  const [isOpen, setOpen] = useState(false);
  const [hasFailed, setFailed] = useState(false);
  const label = report.isDraft ? '导出草稿' : '导出报告';
  const name = `${report.title}${report.isDraft ? '-草稿' : ''}`;

  function print() {
    setFailed(false);
    return printReport(name, report, view);
  }

  return (
    <>
      {hasFailed ? (
        <ErrorStrip title="打印窗口没打开。" onRetry={() => print().catch(() => setFailed(true))}>
          也可以先导出 Markdown。
        </ErrorStrip>
      ) : null}
      {isOpen ? (
        <div className="rp-exports" role="group" aria-label={label}>
          <DoneButton done="PDF" onClick={print} onFail={() => setFailed(true)}>
            PDF
          </DoneButton>
          <DoneButton
            done="已导出"
            onClick={() => download(`${name}.md`, toMarkdown(report), 'text/markdown')}
          >
            Markdown
          </DoneButton>
          <p className="ui-hint">要 PDF，在打印窗口里选「另存为 PDF」。</p>
        </div>
      ) : null}
      <button
        type="button"
        className="ui-btn"
        aria-expanded={isOpen}
        onClick={() => setOpen(!isOpen)}
      >
        <Icon name="down" />
        {label}
      </button>
    </>
  );
}

/** 报告右栏：每种结果各有几条、质检、导出、结案。 */
function ReportSide({ report }: { report: CaseReport }) {
  const { caseId, view, lockedNote, close } = useCase();
  // 一条都没确认、又还没判完时，没有什么可导出的
  const canExport = report.items.length > 0 || !report.isDraft;
  return (
    <Zone
      title="复核结果"
      toast={<CaseToast />}
      foot={
        <>
          {canExport ? <Exports report={report} view={view} /> : null}
          <NextStep>
            <button
              type="button"
              className="ui-btn ui-btn--fill"
              disabled={lockedNote !== null}
              onClick={close}
            >
              结案
            </button>
          </NextStep>
        </>
      }
    >
      <dl className="rp-tally">
        {report.tally.map(({ name, n }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{n}</dd>
          </div>
        ))}
      </dl>
      {report.notes.map((note) => (
        <p key={note} className="ui-zone__note">
          {note}
        </p>
      ))}
      <QualityLine caseId={caseId} report={report} />
    </Zone>
  );
}

export default ReportSide;
