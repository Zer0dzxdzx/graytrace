import { useEffect, useState } from 'react';
import { Alert, Button, Spin, Typography } from 'antd';
import { getLexiconStats } from '../../../api/lexicon';
import type { LexiconStats } from '../../../api/lexicon';

const { Text } = Typography;

interface LexiconStatusCardProps {
  onOpenDrawer: () => void;
  refreshKey?: number;
}

function LexiconStatusCard({ onOpenDrawer, refreshKey = 0 }: LexiconStatusCardProps) {
  const [stats, setStats] = useState<LexiconStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    getLexiconStats()
      .then((data) => {
        if (!cancelled) {
          setStats(data);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="p2i-premium-card" style={cardStyle}>
        <div style={centerStyle}>
          <Spin size="small" />
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="p2i-premium-card" style={cardStyle}>
        <Alert
          type="warning"
          showIcon
          message="词库状态暂不可用"
          description="请确认后端服务可用后再查看候选区。"
        />
        <Button
          block
          style={reviewButtonStyle}
          aria-label="查看候选词审核说明"
          onClick={onOpenDrawer}
        >
          查看审核说明
        </Button>
      </div>
    );
  }

  return (
    <div className="p2i-premium-card" style={cardStyle}>
      <div style={rowStyle}>
        <Text type="secondary">主词库</Text>
        <Text strong>{stats.mainLexiconSize} 条</Text>
      </div>
      <div style={rowStyle}>
        <Text type="secondary">候选区</Text>
        <Text strong style={{ color: '#be123c' }}>{stats.pendingCount} 条待审</Text>
      </div>
      <div style={rowStyle}>
        <Text type="secondary">版本</Text>
        <Text strong>{stats.lexiconVersion}</Text>
      </div>
      <Button
        type="primary"
        block
        style={reviewButtonStyle}
        onClick={onOpenDrawer}
      >
        审核候选词
      </Button>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  padding: '16px 20px',
  minHeight: 120,
};

const centerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: 120,
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '4px 0',
};

const reviewButtonStyle: React.CSSProperties = {
  marginTop: 12,
  borderRadius: 8,
  fontWeight: 700,
};

export default LexiconStatusCard;
