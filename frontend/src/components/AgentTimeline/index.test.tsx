import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import AgentTimeline from './index';
import type { AgentStep } from '../../../../contracts/generated/types';

const makeStep = (overrides: Partial<AgentStep> = {}): AgentStep => ({
  id: 'step-1',
  agentName: 'compliance_clean',
  status: 'success',
  inputSummary: '输入摘要',
  outputSummary: '输出摘要',
  durationMs: 1500,
  createdAt: '2026-05-22T10:00:00Z',
  ...overrides,
});

const fourSteps: AgentStep[] = [
  makeStep({ id: '1', agentName: 'compliance_clean', status: 'success', durationMs: 100 }),
  makeStep({ id: '2', agentName: 'classify_extract', status: 'failed', durationMs: 200 }),
  makeStep({ id: '3', agentName: 'cluster_link', status: 'running', durationMs: 300 }),
  makeStep({ id: '4', agentName: 'report_qa', status: 'pending', durationMs: 400 }),
];

function renderWithRouter(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('AgentTimeline', () => {
  it('renders a quiet flow step for each agent step', () => {
    renderWithRouter(<AgentTimeline steps={fourSteps} />);
    const steps = document.querySelectorAll('.agent-timeline-step');
    expect(steps).toHaveLength(4);
  });

  it('does not render heavy card nodes or connector elements', () => {
    renderWithRouter(<AgentTimeline steps={fourSteps} />);
    const nodes = document.querySelectorAll('.timeline-node');
    const connectors = document.querySelectorAll('.timeline-connector');
    expect(nodes).toHaveLength(0);
    expect(connectors).toHaveLength(0);
  });

  it('shows zero state when steps empty', () => {
    renderWithRouter(<AgentTimeline steps={[]} />);
    expect(screen.getByText('暂无 Agent 执行记录')).toBeInTheDocument();
  });

  it('displays Chinese agent names', () => {
    renderWithRouter(<AgentTimeline steps={[makeStep({ agentName: 'compliance_clean' })]} />);
    expect(screen.getByText('文本清洗')).toBeInTheDocument();
  });

  it('maps all four agent names to Chinese', () => {
    renderWithRouter(<AgentTimeline steps={fourSteps} />);
    expect(screen.getByText('文本清洗')).toBeInTheDocument();
    expect(screen.getByText('实体抽取')).toBeInTheDocument();
    expect(screen.getByText('聚类链路')).toBeInTheDocument();
    expect(screen.getByText('报告质检')).toBeInTheDocument();
  });

  it('formats durationMs as seconds with one decimal', () => {
    renderWithRouter(<AgentTimeline steps={[makeStep({ durationMs: 3500 })]} />);
    expect(screen.getByText('3.5s')).toBeInTheDocument();
  });

  it('keeps sub-100ms cache-hit durations visible', () => {
    renderWithRouter(<AgentTimeline steps={[makeStep({ durationMs: 35 })]} />);
    expect(screen.getByText('<100ms')).toBeInTheDocument();
  });

  it('formats durationMs as 0.0s for zero', () => {
    renderWithRouter(<AgentTimeline steps={[makeStep({ durationMs: 0 })]} />);
    expect(screen.getByText('0.0s')).toBeInTheDocument();
  });

  it('shows two-digit sequence numbers for scanning', () => {
    renderWithRouter(<AgentTimeline steps={fourSteps} />);
    expect(screen.getByText('01')).toBeInTheDocument();
    expect(screen.getByText('04')).toBeInTheDocument();
  });

  it('renders quiet status label text', () => {
    renderWithRouter(<AgentTimeline steps={[makeStep({ status: 'success' })]} />);
    expect(screen.getByText('已通过')).toBeInTheDocument();
  });

  it('shows agent step descriptions', () => {
    renderWithRouter(<AgentTimeline steps={fourSteps} />);
    expect(screen.getByText('输入规范化与脱敏处理')).toBeInTheDocument();
    expect(screen.getByText('抽取账号、平台与黑话')).toBeInTheDocument();
    expect(screen.getByText('生成证据与实体关系')).toBeInTheDocument();
    expect(screen.getByText('校验结论可追溯性')).toBeInTheDocument();
  });
});
