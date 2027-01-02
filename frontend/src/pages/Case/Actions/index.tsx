import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import CaseToast from '../../../case/CaseToast';
import { useCase } from '../../../case/useCase';
import { CLOSED_NOTE } from '../../../case/words';
import DoneButton from '../../../components/DoneButton';
import ErrorStrip from '../../../components/ErrorStrip';
import Icon from '../../../components/Icon';
import PageTitle from '../../../components/PageTitle';
import Zone from '../../../components/Zone';
import { routes } from '../../../routes';
import { download } from '../../../utils/download';
import { buildDisposalPlan, type PlanRow } from '../shared/disposalPlan';
import NextStep, { BackToWork } from '../shared/NextStep';
import RecordList from '../shared/RecordList';
import { caseRecords } from '../shared/records';
import { applyDecisions } from '../shared/reviewed';
import { OriginalTable, PlanTable } from './PlanTable';
import { toCopyText, toCsv } from './toCsv';
import './style.css';

/** 把清单交出去：复制成文字，或者导出成表格。 */
function HandOver({ plan, onFail }: { plan: PlanRow[]; onFail: () => void }) {
  const { record, view } = useCase();
  const isPartial = view.counts.open > 0;
  const text = toCopyText(plan);
  return (
    <div className="ac-tools">
      {text ? (
        <DoneButton
          done="已复制"
          onClick={() => navigator.clipboard.writeText(text)}
          onFail={onFail}
        >
          复制清单
        </DoneButton>
      ) : null}
      <DoneButton
        icon="down"
        done="已导出"
        onClick={() =>
          download(
            `${record.title}-处置清单${isPartial ? '-没判完' : ''}.csv`,
            toCsv(plan),
            'text/csv',
          )
        }
      >
        导出清单
      </DoneButton>
    </div>
  );
}

/** 右栏：处理记录，下面是下一步。判完看报告，也可以直接结案。一条都没确认时下一步在左边，这里只留记录。 */
function ActionsSide({ hasPlan, isWaiting }: { hasPlan: boolean; isWaiting: boolean }) {
  const { caseId, record, view, lockedNote, close } = useCase();
  const { confirmed, falseAlarm, missed, clear } = view.counts;
  const judged = confirmed + falseAlarm + missed + clear;
  const records = useMemo(
    () => caseRecords(view, record.reviewDecisions, record.events ?? []),
    [view, record],
  );
  return (
    <Zone
      title="处理记录"
      toast={<CaseToast />}
      foot={
        isWaiting ? null : (
          <>
            {judged > 0 ? (
              <p className="ac-judged">
                已判 {judged} 条{falseAlarm > 0 ? `，其中误报 ${falseAlarm} 条` : ''}
              </p>
            ) : null}
            <NextStep
              meanwhile={
                hasPlan ? (
                  <Link className="ui-btn" to={routes.report(caseId)}>
                    先看报告草稿
                  </Link>
                ) : null
              }
            >
              <button
                type="button"
                className="ui-btn"
                disabled={lockedNote !== null}
                onClick={close}
              >
                结案
              </button>
              <Link className="ui-btn ui-btn--fill" to={routes.report(caseId)}>
                看报告
                <Icon name="right" />
              </Link>
            </NextStep>
          </>
        )
      }
    >
      <div className="ac-log">
        <RecordList records={records} isNewestFirst />
      </div>
    </Zone>
  );
}

function titleOf(plan: PlanRow[], open: number): string {
  if (plan.length > 0) return `要交出去的 ${plan.length} 条风险`;
  return open > 0 ? '还没有要交出去的' : '没有要交出去的';
}

/** 标题下面那句：这份清单收了什么，拿到的人怎么用。 */
function leadOf(plan: PlanRow[], open: number): string {
  if (plan.length === 0)
    return open > 0
      ? '在「研判」里点「确认风险」，那条材料就会到这里。'
      : '可疑的都判完了，没有一条确认是风险。';
  const hasOrigins = plan.some(({ message }) => message.origin);
  return `只收人工确认过的。${hasOrigins ? '处置的人按出处回原系统核对。' : '这批没填出处，处置的人要按原话回原系统查。'}`;
}

/** 处置：确认过的风险里，要交给别人去查的账号、群和链接。 */
function ActionsPage() {
  const { record, view, isClosed } = useCase();
  const plan = useMemo(
    () => buildDisposalPlan(view, applyDecisions(view, record.reviewDecisions)),
    [view, record],
  );
  const [hasFailed, setFailed] = useState(false);
  const { open } = view.counts;
  const hasPlan = plan.length > 0;
  const isWaiting = !hasPlan && open > 0 && !isClosed;

  return (
    <div className="ui-desk">
      <div className="ui-page">
        <div className="ac-head">
          <PageTitle
            title={titleOf(plan, open)}
            closedAt={isClosed ? record.closedAt : undefined}
          />
          <p className="ui-lead">
            {isClosed ? `${CLOSED_NOTE}。` : ''}
            {leadOf(plan, open)}
          </p>
          {hasPlan ? <HandOver plan={plan} onFail={() => setFailed(true)} /> : null}
        </div>
        {isWaiting ? (
          <div className="ui-empty__act">
            <BackToWork />
          </div>
        ) : null}
        {hasFailed ? (
          <ErrorStrip title="没复制上。">浏览器不让网页写剪贴板，请用「导出清单」。</ErrorStrip>
        ) : null}
        {hasPlan ? (
          <PlanTable plan={plan} hasOrigins={plan.some(({ message }) => message.origin)} />
        ) : null}
        {hasPlan && open > 0 ? (
          <p className="ui-lead ac-rest">还有 {open} 条待确认，不在清单里。</p>
        ) : null}
        <OriginalTable plan={plan} />
      </div>
      <ActionsSide hasPlan={hasPlan} isWaiting={isWaiting} />
    </div>
  );
}

export default ActionsPage;
