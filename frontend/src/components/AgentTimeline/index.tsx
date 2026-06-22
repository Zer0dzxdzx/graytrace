import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import type { AgentStep } from '../../../../contracts/generated/types';
import {
  AGENT_NAME_LABEL,
  AGENT_STATUS_DISPLAY_LABEL,
  AGENT_STATUS_SIGNAL_COLOR,
  AGENT_STEP_DESCRIPTION,
  AGENT_ROUTE,
} from '../../constants/agents';

function formatDuration(ms: number): string {
  if (ms > 0 && ms < 100) {
    return '<100ms';
  }
  return `${(ms / 1000).toFixed(1)}s`;
}

interface Props {
  steps: AgentStep[];
}

function AgentTimeline({ steps }: Props) {
  if (steps.length === 0) {
    return <div className="agent-timeline-empty">暂无 Agent 执行记录</div>;
  }

  return (
    <div className="timeline-flow" role="list" aria-label="Agent 执行时间线">
      {steps.map((step, i) => {
        const route = AGENT_ROUTE[step.agentName];
        const stepContent = (
          <div
            key={step.id}
            className={`agent-timeline-step${route ? ' agent-timeline-step--link' : ''}`}
            role="listitem"
            style={{ '--agent-step-color': AGENT_STATUS_SIGNAL_COLOR[step.status] } as CSSProperties}
          >
            <div className="agent-timeline-step__index">{String(i + 1).padStart(2, '0')}</div>
            <div className="agent-timeline-step__body">
              <div className="agent-timeline-step__header">
                <span className="agent-timeline-step__name">{AGENT_NAME_LABEL[step.agentName]}</span>
                <span className="agent-timeline-step__status">{AGENT_STATUS_DISPLAY_LABEL[step.status]}</span>
              </div>
              <div className="agent-timeline-step__description">
                {AGENT_STEP_DESCRIPTION[step.agentName]}
              </div>
              <div className="agent-timeline-step__duration">{formatDuration(step.durationMs)}</div>
            </div>
          </div>
        );
        return route ? (
          <Link to={route} key={step.id} style={{ textDecoration: 'none', color: 'inherit' }}>
            {stepContent}
          </Link>
        ) : (
          stepContent
        );
      })}
    </div>
  );
}

export default AgentTimeline;
