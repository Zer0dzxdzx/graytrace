import type { RawIntelImportRequest } from '../../../../contracts/generated/types';

const SOURCE_LABELS: Record<RawIntelImportRequest['sourceType'], string> = {
  simulated: '模拟样本',
  public_sample: '公开样本',
  authorized: '授权数据',
  desensitized: '已脱敏',
  demo_fixed: '固定演示',
};

function buildIntels(parsed: unknown): RawIntelImportRequest[] {
  const arr: Array<Record<string, unknown>> =
    (!Array.isArray(parsed) && parsed && typeof parsed === 'object')
      ? [parsed as Record<string, unknown>]
      : (parsed as Array<Record<string, unknown>>);
  return arr.map((item) => ({
    content: String(item.content ?? ''),
    sourceType: (item.sourceType as RawIntelImportRequest['sourceType']) ?? 'simulated',
    createdAt: item.createdAt ? String(item.createdAt) : new Date().toISOString(),
  }));
}

export interface ParsedInput {
  items: RawIntelImportRequest[];
  isJson: boolean;
  /** 看着像 JSON 却解析不了 */
  looksBroken: boolean;
}

/** JSON（允许多写逗号）按数组拆成多条，其他内容整段算一条。 */
export function parseInput(raw: string): ParsedInput {
  for (const text of [raw, raw.replace(/,\s*(\}|\])/g, '$1')]) {
    try {
      return { items: buildIntels(JSON.parse(text)), isJson: true, looksBroken: false };
    } catch {
      // 换下一种读法
    }
  }
  const content = raw.trim();
  return {
    items: [{ content, sourceType: 'simulated', createdAt: new Date().toISOString() }],
    isJson: false,
    looksBroken: /^[[{]/.test(content),
  };
}

/** 后端会整批退回的三种情况，对应 contracts/models.py 的 RawIntelImportRequest。没问题返回 null。 */
export function findProblem(item: RawIntelImportRequest): string | null {
  if (!item.content) return '没有 content，或者内容是空的';
  if (!SOURCE_LABELS[item.sourceType]) {
    return `sourceType 是「${item.sourceType}」，只能是 ${Object.keys(SOURCE_LABELS).join('、')}`;
  }
  const isTimestamp = /^\d+(\.\d+)?$/.test(item.createdAt);
  const isDate = /^\d{4}-\d{2}-\d{2}/.test(item.createdAt) && !Number.isNaN(Date.parse(item.createdAt));
  if (!isTimestamp && !isDate) return `createdAt 是「${item.createdAt}」，要写成 2026-05-21T09:00:00Z 这样`;
  return null;
}

export function sourceLabel(sourceType: string): string {
  return SOURCE_LABELS[sourceType as RawIntelImportRequest['sourceType']] ?? sourceType;
}
