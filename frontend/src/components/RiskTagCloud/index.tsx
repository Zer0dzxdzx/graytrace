import { useMemo } from 'react';

export interface TagCloudTag {
  label: string;
  weight: number;
  color: string;
}

interface RiskTagCloudProps {
  tags: TagCloudTag[];
}

function hexToRgba(hex: string, opacity: number): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

function hashLabel(label: string): number {
  let hash = 0;
  for (let i = 0; i < label.length; i++) {
    hash = ((hash << 5) - hash + label.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function RiskTagCloud({ tags }: RiskTagCloudProps) {
  const rotations = useMemo(() => {
    return tags.map((tag) => (hashLabel(tag.label) % 11) - 5);
  }, [tags]);

  if (tags.length === 0) {
    return <div />;
  }

  return (
    <div className="tag-cloud" style={{ flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center', gap: 12, padding: 16 }}>
      {tags.map((tag, i) => (
        <span
          key={tag.label}
          className="tag-cloud-item"
          style={{
            fontSize: `${12 + tag.weight * 2}px`,
            color: tag.color,
            backgroundColor: hexToRgba(tag.color, 0.1),
            padding: '4px 12px',
            borderRadius: 16,
            cursor: 'default',
            transition: 'transform 0.2s',
            transform: `rotate(${rotations[i]}deg)`,
          }}
        >
          {tag.label}
        </span>
      ))}
    </div>
  );
}

export default RiskTagCloud;
