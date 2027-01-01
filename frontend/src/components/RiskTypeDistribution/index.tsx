import type { RiskFinding } from '../../../../contracts/generated/types';
import { riskTypeLabel } from '../../constants/colors';

interface RiskTypeDistributionProps {
  riskFindings: RiskFinding[];
}

function RiskTypeDistribution({ riskFindings }: RiskTypeDistributionProps) {
  const counts = new Map<string, number>();
  for (const finding of riskFindings) {
    counts.set(finding.riskType, (counts.get(finding.riskType) ?? 0) + 1);
  }

  const rows = [...counts]
    .map(([riskType, count]) => ({ riskType, count, label: riskTypeLabel(riskType) }))
    .sort((a, b) => b.count - a.count);

  if (rows.length === 0) {
    return <p className="wb-note">暂无风险类型分布</p>;
  }

  const maxCount = Math.max(...rows.map((row) => row.count));

  return (
    <ul className="risk-types">
      {rows.map((row) => (
        <li key={row.riskType}>
          <span>{row.label}</span>
          <span className="risk-types__track" aria-hidden="true">
            <i style={{ width: `${(row.count / maxCount) * 100}%` }} />
          </span>
          <b className="wb-num">{row.count}</b>
        </li>
      ))}
    </ul>
  );
}

export default RiskTypeDistribution;
