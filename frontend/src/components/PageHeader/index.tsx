import type { ReactNode } from 'react';
import { Typography } from 'antd';

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  extra?: ReactNode;
}

function PageHeader({ title, subtitle, extra }: PageHeaderProps) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: 16,
        marginBottom: 24,
      }}
    >
      <div>
        <Typography.Title
          level={3}
          style={{
            margin: 0,
            fontSize: 22,
            fontWeight: 700,
            color: 'var(--color-text-primary)',
            letterSpacing: '-0.3px',
          }}
        >
          {title}
        </Typography.Title>
        {subtitle && (
          <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--color-text-muted)' }}>
            {subtitle}
          </p>
        )}
      </div>
      {extra && <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{extra}</div>}
    </div>
  );
}

export default PageHeader;
