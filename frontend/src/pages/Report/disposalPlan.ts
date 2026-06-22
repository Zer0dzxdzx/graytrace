import type {
  Entity,
  EntityType,
  EvidenceItem,
  RiskFinding,
  RiskLevel,
} from '../../../../contracts/generated/types';
import { ENTITY_TYPE_LABELS } from '../../components/RelationGraph/graphConfig';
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
  entities: Entity[];
  evidenceItems: EvidenceItem[];
  riskFindings: RiskFinding[];
}

const ACTIONABLE_ENTITY_TYPES = new Set<EntityType>([
  'account',
  'contact',
  'link',
  'group',
  'slang',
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
  if (entity.type === 'slang') {
    return {
      priority: 'low',
      action: '沉淀黑话到词库候选区',
      reason: '黑话和话术指纹可进入候选区，由人工 review 后再进入主词库，避免噪声污染。',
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

export function priorityTagColor(priority: DisposalPriority): string {
  if (priority === 'high') return 'red';
  if (priority === 'medium') return 'gold';
  return 'blue';
}

export function buildDisposalPlan(input: BuildDisposalPlanInput): DisposalPlanItem[] {
  const items: DisposalPlanItem[] = [];
  const actionableRiskEvidenceIds = new Set<string>();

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

  return items
    .sort((a, b) => {
      const priorityDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (priorityDiff !== 0) return priorityDiff;
      const targetDiff = TARGET_RANK[a.targetType] - TARGET_RANK[b.targetType];
      if (targetDiff !== 0) return targetDiff;
      return a.id.localeCompare(b.id);
    })
    .slice(0, 6);
}
