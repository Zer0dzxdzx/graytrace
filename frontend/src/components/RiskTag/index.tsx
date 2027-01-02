import type { RiskLevel } from '../../../../contracts/generated/types';
import { RISK_LEVEL_META } from '../../constants/colors';

interface RiskTagProps {
  level: RiskLevel;
  /** 列表里用：只有高危画框，中危、低危只写字 */
  isInRow?: boolean;
}

/** 风险等级。整个界面里只有高危是红的。 */
function RiskTag({ level, isInRow = false }: RiskTagProps) {
  const { label } = RISK_LEVEL_META[level];
  if (level === 'high') return <span className="ui-tag ui-tag--high">{label}</span>;
  return <span className={isInRow ? 'ui-row__level' : 'ui-tag'}>{label}</span>;
}

export default RiskTag;
