import type { AnalysisRunResult } from '../../api/analyze';
import type { CaseSnapshot, ReviewDecision } from '../../api/cases';
import { buildCase } from '../../case/buildCase';
import type { CaseView } from '../../case/types';

/** 测试用的一批材料：第 1 条一人连两处，第 2 条没有关系，第 3 条和第 1 条共用一个群。 */
export const SAMPLE: AnalysisRunResult = {
  cleanIntels: [
    {
      id: 'ci-1',
      rawIntelId: 'ri-1',
      cleanTextMasked: '加微信 wx_****abc 进福利群，用群控软件。',
      redactionStatus: 'redacted',
      piiFlags: [],
    },
    {
      id: 'ci-2',
      rawIntelId: 'ri-2',
      cleanTextMasked: '看纯C源资料。',
      redactionStatus: 'not_required',
      piiFlags: [],
    },
    {
      id: 'ci-3',
      rawIntelId: 'ri-3',
      cleanTextMasked: '**** 也在福利群里。',
      redactionStatus: 'redacted',
      piiFlags: [],
    },
  ],
  materialNumbers: [1, 2, 3],
  failedIntelIds: [],
  entities: [
    {
      id: 'e-1',
      type: 'account',
      valueMasked: 'wx_****abc',
      confidence: 0.92,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'e-2',
      type: 'group',
      valueMasked: '福利群',
      confidence: 0.8,
      evidenceIds: ['ev-1', 'ev-3'],
    },
    { id: 'e-3', type: 'tool', valueMasked: '群控软件', confidence: 0.75, evidenceIds: ['ev-1'] },
    { id: 'e-4', type: 'slang', valueMasked: '纯C源', confidence: 0.88, evidenceIds: ['ev-2'] },
    { id: 'e-5', type: 'contact', valueMasked: '****', confidence: 0.7, evidenceIds: ['ev-3'] },
  ],
  relations: [
    {
      id: 'r-1',
      sourceEntityId: 'e-1',
      targetEntityId: 'e-2',
      relationType: 'lures_to',
      confidence: 0.9,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'r-2',
      sourceEntityId: 'e-1',
      targetEntityId: 'e-3',
      relationType: 'uses_tool',
      confidence: 0.7,
      evidenceIds: ['ev-1'],
    },
    {
      id: 'r-3',
      sourceEntityId: 'e-5',
      targetEntityId: 'e-2',
      relationType: 'lures_to',
      confidence: 0.6,
      evidenceIds: ['ev-3'],
    },
  ],
  evidenceItems: [
    {
      id: 'ev-1',
      sourceIntelId: 'ri-1',
      quoteMasked: '加微信 wx_****abc 进福利群',
      evidenceType: 'source_quote',
      createdAt: '2025-01-01T12:00:00Z',
    },
    {
      id: 'ev-2',
      sourceIntelId: 'ri-2',
      quoteMasked: '纯C源',
      evidenceType: 'source_quote',
      createdAt: '2025-01-05T12:00:00Z',
    },
    {
      id: 'ev-3',
      sourceIntelId: 'ri-3',
      quoteMasked: '福利群',
      evidenceType: 'source_quote',
      createdAt: '2025-01-09T12:00:00Z',
    },
  ],
  riskFindings: [
    { id: 'rf-1', riskType: 'other', riskLevel: 'medium', confidence: 0.95, evidenceIds: ['ev-2'] },
    {
      id: 'rf-2',
      riskType: 'fraud_traffic',
      riskLevel: 'high',
      confidence: 0.8,
      evidenceIds: ['ev-1'],
    },
  ],
  agentSteps: [],
  report: {
    id: 'rpt-1',
    title: '报告',
    sections: [
      { heading: '引流', body: '这条材料把人引到福利群。', evidenceIds: ['ev-1'] },
      { heading: '黑话', body: '出现了黑话。', evidenceIds: ['ev-2'] },
    ],
    evidenceIds: ['ev-1', 'ev-2'],
    qualityIssues: [],
    createdAt: '2025-01-10T00:00:00Z',
  },
};

/** 同一批，按案件页面的样子整理好。 */
export const viewOf = (
  data: Partial<AnalysisRunResult> = {},
  reviewDecisions: ReviewDecision[] = [],
): CaseView =>
  buildCase({ analysisSnapshot: { ...SAMPLE, ...data } as CaseSnapshot, reviewDecisions });

/** 很多条材料，每条一个账号引流到一个群 */
export function manyMessages(count: number): CaseView {
  const list = Array.from({ length: count }, (_, i) => i + 1);
  return viewOf({
    cleanIntels: list.map((n) => ({
      ...SAMPLE.cleanIntels[0],
      id: `ci-${n}`,
      rawIntelId: `ri-${n}`,
    })),
    entities: list.flatMap((n) => [
      { ...SAMPLE.entities[0], id: `a-${n}`, valueMasked: `wx_****${n}`, evidenceIds: [`ev-${n}`] },
      { ...SAMPLE.entities[1], id: `g-${n}`, valueMasked: `群 ${n}`, evidenceIds: [`ev-${n}`] },
    ]),
    relations: list.map((n) => ({
      ...SAMPLE.relations[0],
      id: `r-${n}`,
      sourceEntityId: `a-${n}`,
      targetEntityId: `g-${n}`,
      evidenceIds: [`ev-${n}`],
    })),
    evidenceItems: list.map((n) => ({
      ...SAMPLE.evidenceItems[0],
      id: `ev-${n}`,
      sourceIntelId: `ri-${n}`,
    })),
    riskFindings: [],
  });
}
