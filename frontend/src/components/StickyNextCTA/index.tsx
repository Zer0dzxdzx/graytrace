import { Link } from 'react-router-dom';

interface StickyNextCTAProps {
  to: string;
  label: string;
  ariaLabel?: string;
  color?: string;
  prevTo?: string;
  prevLabel?: string;
}

const baseLinkStyle: React.CSSProperties = {
  position: 'fixed',
  bottom: 28,
  zIndex: 200,
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minHeight: 52,
  paddingInline: 22,
  fontSize: 15,
  fontWeight: 600,
  borderRadius: 26,
  color: '#ffffff',
};

function StickyNextCTA({ to, label, ariaLabel, color = '#1677ff', prevTo, prevLabel }: StickyNextCTAProps) {
  return (
    <>
      {prevTo ? (
        <Link
          to={prevTo}
          aria-label={`上一步：${prevLabel ?? ''}`}
          style={{
            ...baseLinkStyle,
            left: 28,
            background: color,
            boxShadow: `0 12px 32px ${color}52`,
          }}
        >
          <span aria-hidden="true" style={{ marginRight: 6 }}>←</span>
          上一步{prevLabel ? `：${prevLabel}` : ''}
        </Link>
      ) : null}
      <Link
        to={to}
        aria-label={ariaLabel ?? `下一步：${label}`}
        style={{
          ...baseLinkStyle,
          right: 28,
          background: color,
          boxShadow: `0 12px 32px ${color}52`,
        }}
      >
        下一步：{label} <span style={{ marginLeft: 6 }} aria-hidden="true">→</span>
      </Link>
    </>
  );
}

export default StickyNextCTA;
