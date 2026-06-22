import { Empty } from 'antd';
import type { CSSProperties } from 'react';
import type { RiskFinding, RiskType } from '../../../../contracts/generated/types';
import { RISK_TYPE_META } from '../../constants/colors';

interface RiskTypeDistributionProps {
  riskFindings: RiskFinding[];
}

function RiskTypeDistribution({ riskFindings }: RiskTypeDistributionProps) {
  const counts = new Map<RiskType, number>();
  for (const finding of riskFindings) {
    counts.set(finding.riskType, (counts.get(finding.riskType) ?? 0) + 1);
  }

  const rows = (Object.keys(RISK_TYPE_META) as RiskType[])
    .map((riskType) => ({
      riskType,
      count: counts.get(riskType) ?? 0,
      meta: RISK_TYPE_META[riskType],
    }))
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);

  if (rows.length === 0) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无风险类型分布" />;
  }

  const maxCount = Math.max(...rows.map((row) => row.count), 1);

  return (
    <div className="risk-type-distribution" role="list">
      {rows.map((row) => {
        const percent = Math.max((row.count / maxCount) * 100, 7);
        const rowStyle = {
          '--risk-color': row.meta.color,
          '--risk-width': `${percent}%`,
        } as CSSProperties;

        return (
          <div key={row.riskType} className="risk-type-row" role="listitem" style={rowStyle}>
            <div className="risk-type-row__header">
              <span className="risk-type-row__marker" aria-hidden="true" />
              <span className="risk-type-row__label">{row.meta.label}</span>
              <strong className="risk-type-row__count">{row.count}</strong>
            </div>
            <div className="risk-type-row__track" aria-label={`${row.meta.label} ${row.count} 条`}>
              <div className="risk-type-row__bar" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default RiskTypeDistribution;
