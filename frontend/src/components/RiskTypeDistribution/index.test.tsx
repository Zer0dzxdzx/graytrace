import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { RiskFinding } from '../../../../contracts/generated/types';
import RiskTypeDistribution from './index';

const riskFindings: RiskFinding[] = [
  { id: 'rf-1', riskType: 'fraud_traffic', riskLevel: 'high', confidence: 0.9, evidenceIds: ['ev-1'] },
  { id: 'rf-2', riskType: 'fraud_traffic', riskLevel: 'medium', confidence: 0.7, evidenceIds: ['ev-2'] },
  { id: 'rf-3', riskType: 'tool_trade', riskLevel: 'low', confidence: 0.6, evidenceIds: ['ev-3'] },
];

describe('RiskTypeDistribution', () => {
  it('counts findings by real riskType and shows Chinese labels', () => {
    render(<RiskTypeDistribution riskFindings={riskFindings} />);

    expect(screen.getByText('诈骗引流')).toBeInTheDocument();
    expect(screen.getByText('工具贩卖')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('lists the most frequent first and keeps types the front end does not know', () => {
    const unknown = { ...riskFindings[2], riskType: 'new_risk' as RiskFinding['riskType'] };
    render(<RiskTypeDistribution riskFindings={[unknown, ...riskFindings]} />);

    expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual(['诈骗引流2', 'new_risk1', '工具贩卖1']);
  });

  it('renders empty state when no findings exist', () => {
    render(<RiskTypeDistribution riskFindings={[]} />);

    expect(screen.getByText('暂无风险类型分布')).toBeInTheDocument();
  });
});
