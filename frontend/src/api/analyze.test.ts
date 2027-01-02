import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runAnalysis } from './analyze';
import type { AnalysisRunResult } from './analyze';
import type { ApiResponse } from '../../../contracts/generated/types';

const mockCleanIntels = [
  {
    id: 'ci-1',
    rawIntelId: 'ri-1',
    cleanTextMasked: 'cleaned text',
    redactionStatus: 'redacted' as const,
    piiFlags: ['phone'],
  },
];

const mockEntities = [
  {
    id: 'e-1',
    type: 'slang' as const,
    valueMasked: '纯C源',
    confidence: 0.9,
    evidenceIds: ['ev-1'],
  },
];

const mockRelations = [
  {
    id: 'r-1',
    sourceEntityId: 'e-1',
    targetEntityId: 'e-2',
    relationType: 'lures_to' as const,
    confidence: 0.8,
    evidenceIds: ['ev-1'],
  },
];

const mockRiskFindings = [
  {
    id: 'rf-1',
    riskType: 'fraud_traffic' as const,
    riskLevel: 'high' as const,
    confidence: 0.85,
    evidenceIds: ['ev-1'],
  },
];

const mockEvidenceItems = [
  {
    id: 'ev-1',
    sourceIntelId: 'ri-1',
    quoteMasked: '加微信 **** 看纯C源',
    evidenceType: 'source_quote' as const,
    createdAt: '2025-01-01T00:00:00Z',
  },
];

const mockAgentSteps = [
  {
    id: 'as-1',
    agentName: 'compliance_clean' as const,
    status: 'success' as const,
    inputSummary: 'input',
    outputSummary: 'output',
    durationMs: 100,
    createdAt: '2025-01-01T00:00:00Z',
  },
];

function mockOkResponse<T>(data: T): ApiResponse<T> {
  return { ok: true as const, data, error: null };
}

describe('runAnalysis', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns cleanIntels and agentSteps on success', async () => {
    const result: AnalysisRunResult = {
      cleanIntels: mockCleanIntels,
      materialNumbers: [1],
      failedIntelIds: [],
      entities: mockEntities,
      relations: mockRelations,
      riskFindings: mockRiskFindings,
      evidenceItems: mockEvidenceItems,
      agentSteps: mockAgentSteps,
    };
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(mockOkResponse(result)),
    } as Response);

    const data = await runAnalysis([
      { content: 'test intel', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
    ]);

    expect(data.cleanIntels).toEqual(mockCleanIntels);
    expect(data.materialNumbers).toEqual([1]);
    expect(data.entities).toEqual(mockEntities);
    expect(data.riskFindings).toEqual(mockRiskFindings);
    expect(data.agentSteps).toEqual(mockAgentSteps);
  });

  it('throws on HTTP error status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    } as Response);

    await expect(
      runAnalysis([
        { content: 'test', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
      ]),
    ).rejects.toThrow('分析请求失败（500）');
  });

  it('shows the reason the backend gives in detail', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 413,
      json: () => Promise.resolve({ detail: '第 1 条材料超过 5000 字，请拆成几条再分析' }),
    } as Response);

    await expect(
      runAnalysis([
        { content: 'test', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
      ]),
    ).rejects.toThrow('第 1 条材料超过 5000 字，请拆成几条再分析');
  });

  it('throws on business error (!env.ok)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve({
          ok: false,
          data: null,
          error: { code: 'INTERNAL_ERROR', message: 'something broke' },
        }),
    } as Response);

    await expect(
      runAnalysis([
        { content: 'test', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
      ]),
    ).rejects.toThrow('分析请求失败，请稍后重试');
  });

  it('throws Chinese message on network error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('NetworkError'));

    await expect(
      runAnalysis([
        { content: 'test', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
      ]),
    ).rejects.toThrow('网络请求失败，请检查网络连接后重试');
  });

  it('throws Chinese message on JSON parse error', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () => Promise.reject(new Error('Invalid JSON')),
    } as Response);

    await expect(
      runAnalysis([
        { content: 'test', sourceType: 'demo_fixed', createdAt: '2025-01-01T00:00:00Z' },
      ]),
    ).rejects.toThrow('分析结果解析失败，请稍后重试');
  });

  it('sends correctly serialized JSON body', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: () =>
        Promise.resolve(
          mockOkResponse({
            cleanIntels: mockCleanIntels,
            materialNumbers: [1],
            failedIntelIds: [],
            entities: [],
            relations: [],
            riskFindings: [],
            evidenceItems: [],
            agentSteps: mockAgentSteps,
          }),
        ),
    } as Response);

    const items = [
      { content: 'intel A', sourceType: 'simulated' as const, createdAt: '2025-01-01T00:00:00Z' },
    ];
    await runAnalysis(items);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('/api/analyze/run');
    expect(init!.method).toBe('POST');
    expect(init!.headers).toEqual({ 'Content-Type': 'application/json' });

    const body = JSON.parse(init!.body as string);
    expect(body).toEqual(items);
  });
});
