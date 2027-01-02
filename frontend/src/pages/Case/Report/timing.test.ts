import { describe, expect, it } from 'vitest';
import type { AgentName, AgentStep, Report } from '../../../../../contracts/generated/types';
import { RULE_NOTE } from '../../../utils/report';
import { snapshotWith } from '../shared/fixtures';
import { timingOf, writtenBy } from './timing';

const ALL: AgentName[] = ['compliance_clean', 'classify_extract', 'cluster_link', 'report_qa'];
const step = (
  agentName: AgentName,
  durationMs: number,
  status: AgentStep['status'] = 'success',
): AgentStep => ({
  id: agentName,
  agentName,
  status,
  durationMs,
  inputSummary: '',
  outputSummary: '',
  createdAt: '2026-06-01T09:00:00Z',
});
const reportOf = (...bodies: string[]): Report => ({
  ...snapshotWith().report!,
  sections: bodies.map((body) => ({ heading: '风险摘要', body, evidenceIds: [] })),
});
const byModel = reportOf('大模型写的一段。');
const byRules = reportOf(`规则写的一段。${RULE_NOTE}`);

describe('timingOf', () => {
  it('lists only the steps that really ran, with the time each took and the total', () => {
    const timing = timingOf({
      agentSteps: [step('compliance_clean', 120), step('classify_extract', 200)],
      report: byModel,
    })!;
    expect(timing.total).toBe('两步共 320 毫秒。');
    expect(timing.steps).toEqual([
      { name: '合规清洗', method: '没有用大模型', took: '120 毫秒' },
      { name: '分类抽取', method: '规则和词库，也可能用了大模型', took: '200 毫秒' },
    ]);
    expect(timing.warning).toBeNull();
  });

  it('says how each step was done instead of implying every step used a model', () => {
    const methods = (report: Report) =>
      timingOf({ agentSteps: ALL.map((name) => step(name, 2000)), report })!.steps.map(
        ({ method }) => method,
      );
    expect(methods(byModel)).toEqual([
      '没有用大模型',
      '规则和词库，也可能用了大模型',
      '没有用大模型',
      '大模型写，规则核对',
    ]);
    expect(methods(byRules)[3]).toBe('规则写，没有用大模型');
    expect(methods(reportOf('大模型写的。', `规则写的。${RULE_NOTE}`))[3]).toBe(
      '大模型写，1 章由规则写',
    );
  });

  it.each([
    [7, '规则和词库，7 条用了大模型的回答'],
    [0, '规则和词库，没有用大模型'],
  ])('says for how many messages the model answered: %i', (llmAnswers, method) => {
    const agentSteps = [{ ...step('classify_extract', 200), llmAnswers }];
    expect(timingOf({ agentSteps, report: byModel })!.steps[0].method).toBe(method);
  });

  it('writes the status of a step that did not finish, and warns when one failed', () => {
    const timing = timingOf({
      agentSteps: [
        step('compliance_clean', 120),
        step('classify_extract', 200, 'failed'),
        step('cluster_link', 200, 'running'),
        step('report_qa', 200, 'pending'),
      ],
      report: byModel,
    })!;
    expect(timing.steps.map(({ took }) => took)).toEqual([
      '120 毫秒',
      '未通过',
      '执行中',
      '等待中',
    ]);
    expect(timing.warning).toBe('分析有 1 步没做成，结果可能不完整。');
  });

  it('does not write a step of less than a millisecond as zero', () => {
    const timing = timingOf({
      agentSteps: [step('compliance_clean', 0), step('classify_extract', 200)],
      report: byModel,
    })!;
    expect(timing.steps[0].took).toBe('不到 1 毫秒');
    expect(timing.total).toBe('两步共 200 毫秒。');
  });

  it('is left out when the result has no step records', () => {
    expect(timingOf({ agentSteps: [], report: byModel })).toBeNull();
  });

  it('says the answers were stored when a report by the model took milliseconds, so the time is not taken for a live call', () => {
    const total = (durationMs: number) =>
      timingOf({ agentSteps: ALL.map((name) => step(name, durationMs)), report: byModel })!.total;
    expect(total(5)).toBe('四步共 20 毫秒，大模型的回答是以前存下的。');
    expect(total(1500)).toBe('四步共 6.0 秒。');
  });

  it('does not speak of stored answers when rules wrote the report', () => {
    const agentSteps = [step('classify_extract', 5), step('report_qa', 5)];
    expect(timingOf({ agentSteps, report: byRules })!.total).toBe('两步共 10 毫秒。');
    expect(
      timingOf({ agentSteps, report: reportOf('共发现 3 个实体、2 个风险点。') })!.steps[1].method,
    ).toBe('规则写，没有用大模型');
  });
});

describe('writtenBy', () => {
  it('says whether rules, a model, or both wrote the report', () => {
    expect(writtenBy(byRules)).toMatch(/规则写成，没有用大模型/);
    expect(writtenBy(byModel)).toBe('这份报告由大模型写成，引文和号码由规则核对过。');
    expect(writtenBy(reportOf('大模型写的。', `规则写的。${RULE_NOTE}`))).toMatch(/1 章/);
    expect(writtenBy(null)).toBeNull();
  });
});
