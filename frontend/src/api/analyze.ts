import type {
  RawIntelImportRequest,
  CleanIntel,
  AgentStep,
  Entity,
  Relation,
  Report,
  RiskFinding,
  EvidenceItem,
} from '../../../contracts/generated/types';
import { request, withJson } from './request';

export interface AnalysisRunResult {
  cleanIntels: CleanIntel[];
  /** 放进来的第 k 条成了第几条材料，从 1 起。一字不差的合并成一条，写同一个数；没有能看见的字的没收，写 null */
  materialNumbers: Array<number | null>;
  /** 分析时出了错、没有结果的材料，写的是 cleanIntels 里的 id。没有结果不等于没有风险 */
  failedIntelIds: string[];
  entities: Entity[];
  relations: Relation[];
  riskFindings: RiskFinding[];
  evidenceItems: EvidenceItem[];
  agentSteps: AgentStep[];
  /** Backend returns this from Day 6 onward; Day 4-5 builds emit null. */
  report?: Report | null;
}

/** 失败时抛 ApiError：一条都没有是 422，太多或太长是 413，原因写在 message 里。 */
export function runAnalysis(items: RawIntelImportRequest[]): Promise<AnalysisRunResult> {
  return request('分析', '/api/analyze/run', withJson('POST', items));
}
