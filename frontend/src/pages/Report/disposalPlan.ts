import type {
  CleanIntel,
  Entity,
  EntityType,
  EvidenceItem,
  RiskFinding,
  RiskLevel,
} from '../../../../contracts/generated/types';
import { entityRisks, LEVEL_RANK } from '../../components/RelationGraph/model';
import { sourceNumber } from '../../components/SourceStrip/quotes';
import { ENTITY_TYPE_LABELS } from '../../constants/entities';
import { RISK_LEVEL_META, RISK_TYPE_META } from '../../constants/colors';

export type DisposalPriority = 'high' | 'medium' | 'low';

export interface DisposalPlanItem {
  id: string;
  priority: DisposalPriority;
  action: string;
  targetType: 'risk' | 'entity' | 'sample';
  targetId: string;
  targetLabel: string;
  reason: string;
  evidenceIds: string[];
}

export interface BuildDisposalPlanInput {
  /** 用来按材料先后排，不传就只按风险和置信度排 */
  cleanIntels?: CleanIntel[];
  entities: Entity[];
  evidenceItems: EvidenceItem[];
  riskFindings: RiskFinding[];
}

/** 黑话不在里面：要么词库里已经有，要么后端已经把它放进候选区，没有要人做的事 */
const ACTIONABLE_ENTITY_TYPES = new Set<EntityType>([
  'account',
  'contact',
  'link',
  'group',
  'tool',
]);

const PRIORITY_RANK: Record<DisposalPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};
const TARGET_RANK: Record<DisposalPlanItem['targetType'], number> = {
  risk: 0,
  entity: 1,
  sample: 2,
};

function unique(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)));
}

function intersects(values: string[], allowedValues: Set<string>): boolean {
  return values.some((value) => allowedValues.has(value));
}

function priorityForRisk(level: RiskLevel): DisposalPriority {
  if (level === 'high') return 'high';
  if (level === 'medium') return 'medium';
  return 'low';
}

function riskTargetLabel(risk: RiskFinding): string {
  const typeLabel = RISK_TYPE_META[risk.riskType]?.label ?? risk.riskType;
  const levelLabel = RISK_LEVEL_META[risk.riskLevel]?.label ?? risk.riskLevel;
  return `${typeLabel} / ${levelLabel}`;
}

function actionForEntity(entity: Entity): Pick<DisposalPlanItem, 'action' | 'priority' | 'reason'> | null {
  if (entity.type === 'account' || entity.type === 'contact') {
    return {
      priority: entity.confidence >= 0.85 ? 'high' : 'medium',
      action: '核查并处置关联账号',
      reason: '账号或联系方式是后续引流、交易和复联的关键抓手，需进入人工复核和处置队列。',
    };
  }
  if (entity.type === 'link') {
    return {
      priority: 'medium',
      action: '隔离并监控引流入口',
      reason: '链接只做字符串研判，不自动访问；应加入监控清单并由人工确认是否封堵。',
    };
  }
  if (entity.type === 'group') {
    return {
      priority: 'medium',
      action: '标记群组为关联复核对象',
      reason: '群组是多线索汇聚节点，适合关联账号、话术和入口做二次研判。',
    };
  }
  if (entity.type === 'tool') {
    return {
      priority: 'medium',
      action: '核查工具资产传播链路',
      reason: '工具资产可能对应下载包、专用 App 或自动化脚本，需要和账号、链接一起复核。',
    };
  }
  return null;
}

function entityTargetLabel(entity: Entity): string {
  const typeLabel = ENTITY_TYPE_LABELS[entity.type] ?? entity.type;
  return `${typeLabel}：${entity.valueMasked}`;
}

export function priorityLabel(priority: DisposalPriority): string {
  if (priority === 'high') return '高优先级';
  if (priority === 'medium') return '中优先级';
  return '低优先级';
}

/** 同一个动作、同一个理由的对象并成一组，动作和理由只写一遍。组的顺序不变。 */
export function groupByAction(items: DisposalPlanItem[]): DisposalPlanItem[][] {
  const groups = new Map<string, DisposalPlanItem[]>();
  for (const item of items) {
    const key = `${item.priority}|${item.action}|${item.reason}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()];
}

/**
 * 全部处置项，最要紧的在前：先看优先级，再看牵连到的风险等级和置信度，都一样就按材料先后。
 * 后端每次给的编号都是随机的，不能拿来排序。
 */
export function buildDisposalPlan(input: BuildDisposalPlanInput): DisposalPlanItem[] {
  const items: DisposalPlanItem[] = [];
  const ranks = new Map<string, number[]>();
  const actionableRiskEvidenceIds = new Set<string>();
  const risks = entityRisks(input);
  const sourceOf = new Map(input.evidenceItems.map((item) => [item.id, sourceNumber({ cleanIntels: input.cleanIntels ?? [] }, item.sourceIntelId)]));
  /** 数字小的排前面 */
  const rankOf = (level: RiskLevel | undefined, confidence: number, evidenceIds: string[]) => [
    -(level ? LEVEL_RANK[level] ?? 0 : 0),
    -confidence,
    Math.min(...evidenceIds.map((id) => sourceOf.get(id) || Infinity)),
  ];

  for (const risk of input.riskFindings) {
    if (risk.confidence == null) continue;
    if (risk.riskLevel === 'low' && risk.confidence < 0.7) continue;
    const riskEvidenceIds = unique(risk.evidenceIds);
    if (risk.riskLevel !== 'low') {
      for (const evidenceId of riskEvidenceIds) {
        actionableRiskEvidenceIds.add(evidenceId);
      }
    }
    items.push({
      id: `risk-${risk.id}`,
      priority: priorityForRisk(risk.riskLevel),
      action: risk.riskLevel === 'high' ? '优先复核高危引流链路' : '复核风险线索并补充证据',
      targetType: 'risk',
      targetId: risk.id,
      targetLabel: riskTargetLabel(risk),
      reason: '风险研判已绑定证据，应先确认关键证据是否充分，再决定封禁、监控或降级观察。',
      evidenceIds: riskEvidenceIds,
    });
    ranks.set(`risk-${risk.id}`, rankOf(risk.riskLevel, risk.confidence, riskEvidenceIds));
  }

  for (const entity of input.entities) {
    if (!ACTIONABLE_ENTITY_TYPES.has(entity.type)) continue;
    const entityEvidenceIds = unique(entity.evidenceIds);
    const linkedRiskEvidenceIds = entityEvidenceIds.filter((evidenceId) => (
      actionableRiskEvidenceIds.has(evidenceId)
    ));
    if (!intersects(entityEvidenceIds, actionableRiskEvidenceIds)) continue;
    const action = actionForEntity(entity);
    if (!action) continue;
    items.push({
      id: `entity-${entity.id}`,
      targetType: 'entity',
      targetId: entity.id,
      targetLabel: entityTargetLabel(entity),
      evidenceIds: linkedRiskEvidenceIds,
      ...action,
    });
    ranks.set(`entity-${entity.id}`, rankOf(risks.get(entity.id), entity.confidence, entityEvidenceIds));
  }

  if (items.length === 0) {
    const fallbackEvidence = input.evidenceItems[0]?.id ? [input.evidenceItems[0].id] : [];
    return [
      {
        id: 'sample-low-risk-observe',
        priority: 'low',
        action: '保留为低风险观察样本',
        targetType: 'sample',
        targetId: 'current-analysis',
        targetLabel: '当前分析样本',
        reason: '当前样本未形成可处置的高置信风险，可进入观察集并等待更多关联证据。',
        evidenceIds: fallbackEvidence,
      },
    ];
  }

  return items.sort((a, b) => {
    const [left, right] = [a, b].map((item) => [PRIORITY_RANK[item.priority], TARGET_RANK[item.targetType], ...ranks.get(item.id)!]);
    const at = left.findIndex((value, i) => value !== right[i]);
    return at >= 0 ? left[at] - right[at] : a.targetLabel.localeCompare(b.targetLabel, 'zh-CN');
  });
}
