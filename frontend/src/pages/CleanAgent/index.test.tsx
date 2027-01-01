import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test } from 'vitest';
import CleanAgentPage from './index';
import { useAnalysisStore } from '../../store/analysisStore';
import type { AnalysisRunResult } from '../../api/analyze';

const resultWithCleanMetrics: AnalysisRunResult = {
  cleanIntels: [
    {
      id: 'ci-1',
      rawIntelId: 'intel-001',
      cleanTextMasked: '加微信 **** 进群体验首单 99 元',
      redactionStatus: 'redacted',
      piiFlags: ['phone'],
    },
    {
      id: 'ci-2',
      rawIntelId: 'intel-004',
      cleanTextMasked: '群公告：平台安全提示，不要泄露验证码',
      redactionStatus: 'not_required',
      piiFlags: [],
    },
  ],
  entities: [],
  relations: [],
  riskFindings: [],
  evidenceItems: [],
  agentSteps: [
    {
      id: 'step-1',
      agentName: 'compliance_clean',
      status: 'success',
      inputSummary: 'rawIntels=4',
      outputSummary: 'cleanIntels=2, exactDuplicates=1, nearDuplicates=1, piiFlags=2',
      durationMs: 18,
      createdAt: '2026-06-08T10:00:00Z',
    },
  ],
  report: null,
};

beforeEach(() => {
  useAnalysisStore.setState({ lastInput: null, lastResult: null, error: null });
});

function renderPage() {
  return render(
    <MemoryRouter>
      <CleanAgentPage />
    </MemoryRouter>,
  );
}

test('shows compliance clean governance metrics from the agent step summary', () => {
  useAnalysisStore.getState().setResult(
    [
      {
        content: '加微信 13812341234 进群体验首单 99 元',
        sourceType: 'simulated',
        createdAt: '2026-06-08T10:00:00Z',
      },
    ],
    resultWithCleanMetrics,
  );

  renderPage();

  expect(screen.getByText('清洗结果')).toBeInTheDocument();
  expect(screen.getByText('保留样本')).toBeInTheDocument();
  expect(screen.getByText('精确重复')).toBeInTheDocument();
  expect(screen.getByText('近重复识别')).toBeInTheDocument();
  expect(screen.getByText('PII 命中')).toBeInTheDocument();
  expect(screen.getByText('2 条')).toBeInTheDocument();
  expect(screen.getByText('1 条精确重复')).toBeInTheDocument();
  expect(screen.getByText('1 条近似话术')).toBeInTheDocument();
  expect(screen.getByText('2 个敏感标识')).toBeInTheDocument();
});

test('shows unknown markers for missing or malformed clean summary metrics instead of silent zeroes', () => {
  useAnalysisStore.getState().setResult(
    [
      {
        content: '加微信 13812341234 进群体验首单 99 元',
        sourceType: 'simulated',
        createdAt: '2026-06-08T10:00:00Z',
      },
    ],
    {
      ...resultWithCleanMetrics,
      agentSteps: [
        {
          id: 'step-1',
          agentName: 'compliance_clean',
          status: 'success',
          inputSummary: 'rawIntels=2',
          outputSummary: 'cleanIntels=2, exactDuplicates=, nearDuplicates= , piiFlags=0',
          durationMs: 18,
          createdAt: '2026-06-08T10:00:00Z',
        },
      ],
    },
  );

  renderPage();

  expect(screen.getByText('2 条')).toBeInTheDocument();
  expect(screen.getAllByText('--')).toHaveLength(2);
  expect(screen.getByText('0 个敏感标识')).toBeInTheDocument();
  expect(screen.queryByText('0 条精确重复')).not.toBeInTheDocument();
  expect(screen.queryByText('0 条近似话术')).not.toBeInTheDocument();
});

test('summarizes large batch text instead of rendering every raw and clean item', () => {
  const lastInput = Array.from({ length: 65 }, (_, index) => ({
    content: `原始批量线索 ${index + 1}`,
    sourceType: 'simulated' as const,
    createdAt: '2026-06-09T10:00:00Z',
  }));
  const lastResult: AnalysisRunResult = {
    cleanIntels: lastInput.map((_, index) => ({
      id: `ci-${index + 1}`,
      rawIntelId: `ri-${index + 1}`,
      cleanTextMasked: `脱敏批量线索 ${index + 1}`,
      redactionStatus: 'redacted',
      piiFlags: [],
    })),
    entities: [],
    relations: [],
    riskFindings: [],
    evidenceItems: [],
    agentSteps: [
      {
        id: 'step-1',
        agentName: 'compliance_clean',
        status: 'success',
        inputSummary: 'rawIntels=65',
        outputSummary: 'cleanIntels=65, exactDuplicates=0, nearDuplicates=0, piiFlags=0',
        durationMs: 22,
        createdAt: '2026-06-09T10:00:00Z',
      },
    ],
    report: null,
  };

  useAnalysisStore.getState().setResult(lastInput, lastResult);

  renderPage();

  expect(screen.getByText('先列出 5 条，有改动的优先')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '显示全部 65 条' })).toHaveAttribute('aria-expanded', 'false');

  // 原文和脱敏后的文本都在 .clean-diff 里，超出预览上限的不渲染
  const diffContainer = document.querySelector('.clean-diff')!;
  expect(diffContainer).not.toBeNull();
  expect(diffContainer).toHaveTextContent('原始批量线索 1');
  expect(diffContainer).toHaveTextContent('原始批量线索 5');
  expect(diffContainer).not.toHaveTextContent('原始批量线索 6');
  expect(diffContainer).toHaveTextContent('脱敏批量线索 5');
  expect(diffContainer).not.toHaveTextContent('脱敏批量线索 6');

  fireEvent.click(screen.getByRole('button', { name: '显示全部 65 条' }));
  expect(diffContainer).toHaveTextContent('脱敏批量线索 65');
  fireEvent.click(screen.getByRole('button', { name: '只看 5 条' }));
  expect(diffContainer).not.toHaveTextContent('脱敏批量线索 6');
});

test('puts the messages that were changed into the preview, in their original order', () => {
  const texts = Array.from({ length: 12 }, (_, index) => `普通内容 ${index + 1}。`);
  texts[8] = '加微信 wx_abc123。';
  useAnalysisStore.getState().setResult(
    texts.map((content) => ({ content, sourceType: 'simulated' as const, createdAt: '2026-06-09T10:00:00Z' })),
    {
      ...resultWithCleanMetrics,
      cleanIntels: texts.map((text, index) => ({
        id: `ci-${index + 1}`,
        rawIntelId: `ri-${index + 1}`,
        cleanTextMasked: text.replace('wx_abc123', 'wx_****123'),
        redactionStatus: 'redacted',
        piiFlags: [],
      })),
    },
  );
  renderPage();

  const labels = Array.from(document.querySelectorAll('.clean-diff li > b'), (label) => label.textContent);
  expect(labels).toEqual(['材料 1', '材料 2', '材料 3', '材料 4', '材料 9']);
});

test('offers the sample or the import page while there is no result, and no next step', () => {
  renderPage();

  expect(screen.getByRole('button', { name: '跑一遍样例' })).toBeEnabled();
  expect(screen.getByRole('link', { name: '前往情报导入' })).toHaveAttribute('href', '/import');
  expect(screen.queryByRole('link', { name: /下一步/ })).toBeNull();
});
