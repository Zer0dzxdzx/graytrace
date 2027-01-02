import type { CaseSnapshot } from '../api/cases';
import type { RiskFinding } from '../../../contracts/generated/types';
import { rankFindings } from '../utils/rank';
import { riskTypeLabel } from '../constants/colors';
import { isBlankValue } from '../constants/entities';
import { isVagueGroup } from './names';
import { shortTime } from './time';
import { FAILED } from './words';

/** 服务器收的标题最多这么长 */
export const MAX_TITLE = 120;

/** 去掉头尾的空格，太长就截断。按整个字数，不会把表情切成两半：服务器不收半个字。 */
export function fitTitle(text: string): string {
  return Array.from(text.trim()).slice(0, MAX_TITLE).join('');
}

/** 判出最多的那一类；一样多时取等级更高的。一条高危盖不住另外十几条说的事。 */
function mainFinding(findings: RiskFinding[]): RiskFinding | undefined {
  const count = (type: string) => findings.filter((finding) => finding.riskType === type).length;
  // sort 是稳定的，数目一样就保持 rankFindings 排好的先后
  return rankFindings(findings).sort((a, b) => count(b.riskType) - count(a.riskType))[0];
}

/** 自动起的案件名：最多的风险类型，加第一个有名字的群；没有这样的群就加时间。 */
export function caseTitle(
  {
    riskFindings,
    entities,
    failedIntelIds = [],
  }: Pick<CaseSnapshot, 'riskFindings' | 'entities' | 'failedIntelIds'>,
  now = new Date(),
): string {
  const top = mainFinding(riskFindings);
  const group = entities.find(
    (entity) =>
      entity.type === 'group' && !isVagueGroup(entity) && !isBlankValue(entity.valueMasked),
  );
  const failed = failedIntelIds.length;
  // 写上几条：「有没分析成的」容易读成「有没有」
  const calm = failed > 0 ? `有 ${failed} 条${FAILED}` : '系统没发现风险';
  const kind = top ? riskTypeLabel(top.riskType) : calm;
  return fitTitle(`${kind}，${group?.valueMasked ?? shortTime(now)}`);
}
