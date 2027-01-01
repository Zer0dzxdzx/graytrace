import type {
  RawIntelImportRequest,
  ApiResponse,
  ErrResponse,
  CleanIntel,
  AgentStep,
  Entity,
  Relation,
  Report,
  RiskFinding,
  EvidenceItem,
} from '../../../contracts/generated/types';

export interface AnalysisRunResult {
  cleanIntels: CleanIntel[];
  entities: Entity[];
  relations: Relation[];
  riskFindings: RiskFinding[];
  evidenceItems: EvidenceItem[];
  agentSteps: AgentStep[];
  /** Backend returns this from Day 6 onward; Day 4-5 builds emit null. */
  report?: Report | null;
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '';

export async function runAnalysis(items: RawIntelImportRequest[]): Promise<AnalysisRunResult> {
  let r: Response;
  try {
    r = await fetch(`${BASE_URL}/api/analyze/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(items),
    });
  } catch (err: unknown) {
    console.error('runAnalysis network error:', err);
    throw new Error('网络请求失败，请检查网络连接后重试');
  }

  if (!r.ok) {
    let message = `分析请求失败（${r.status}）`;
    try {
      const body: ErrResponse & { detail?: unknown } = await r.json();
      if (typeof body?.detail === 'string') {
        message = body.detail;
      } else if (body?.error?.message) {
        message = body.error.message;
        if (body.error.code) {
          message = `[${body.error.code}] ${message}`;
        }
        if (body.error.details) {
          const detailStr = JSON.stringify(body.error.details);
          message = `${message} — ${detailStr}`;
        }
      }
    } catch {
      // response body not JSON, use default message
    }
    throw new Error(message);
  }


  let env: ApiResponse<AnalysisRunResult>;
  try {
    env = await r.json();
  } catch (err: unknown) {
    console.error('runAnalysis JSON parse error:', err);
    throw new Error('分析结果解析失败，请稍后重试');
  }

  if (!env.ok) {
    console.error('analyze failed:', env.error.message);
    throw new Error('分析请求失败，请稍后重试');
  }
  return env.data;
}
