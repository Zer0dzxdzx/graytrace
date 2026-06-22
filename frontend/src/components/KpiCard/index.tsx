import { Typography } from 'antd';

interface KpiCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  variant?: 'default' | 'warning';
  children?: React.ReactNode;
}

function KpiCard({ title, value, subtitle, variant = 'default', children }: KpiCardProps) {
  const isWarning = variant === 'warning';

  return (
    <div
      className={isWarning ? 'kpi-card--warning p2i-premium-card p2i-risk-accent' : 'kpi-card p2i-premium-card'}
      style={isWarning ? { borderLeft: '4px solid var(--color-kpi-warning-border)' } : undefined}
    >
      <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}>
            {isWarning && (
              <span
                style={{
                  display: 'inline-block',
                  width: 9,
                  height: 9,
                  borderRadius: '50%',
                  background: '#ef4444',
                  animation: 'alert-dot-blink 1s ease-in-out infinite',
                  boxShadow: '0 0 6px rgba(239,68,68,0.6)',
                }}
              />
            )}
            <Typography.Text type="secondary">{title}</Typography.Text>
          </div>
          <div className={isWarning ? 'kpi-value--pulse' : undefined}>
            <Typography.Title level={2} style={{ margin: 0 }}>
              {value}
            </Typography.Title>
          </div>
          {subtitle && (
            <div className="kpi-subtitle" style={{ fontSize: 12, color: '#8c8c8c' }}>
              {subtitle}
            </div>
          )}
        </div>
        {children && <div>{children}</div>}
      </div>
    </div>
  );
}

export default KpiCard;
