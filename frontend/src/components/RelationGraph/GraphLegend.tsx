import type { EntityType, RelationType } from '../../../../contracts/generated/types';
import {
  ENTITY_COLORS,
  ENTITY_SHAPES,
  EDGE_STYLES,
  RELATION_LABELS,
  ENTITY_TYPE_LABELS,
} from './graphConfig';

const ENTITY_TYPES: EntityType[] = [
  'account', 'group', 'link', 'platform',
  'tool', 'amount', 'slang', 'contact',
];

const RELATION_TYPES: RelationType[] = [
  'lures_to',
  'transacts_via',
  'on_platform',
  'uses_tool',
  'same_operator',
];

/* ---- tiny inline shape icons ---- */

function ShapeIcon({ shape, color, size = 10 }: { shape: string; color: string; size?: number }) {
  const s = size;
  switch (shape) {
    case 'circle':
      return (
        <svg width={s} height={s}>
          <circle cx={s / 2} cy={s / 2} r={s / 2 - 1} fill={color} />
        </svg>
      );
    case 'rect':
      return (
        <svg width={s} height={s}>
          <rect x={0.5} y={0.5} width={s - 1} height={s - 1} rx={1.5} fill={color} />
        </svg>
      );
    case 'hexagon': {
      const cx = s / 2;
      const cy = s / 2;
      const r = s / 2 - 0.5;
      const pts = Array.from({ length: 6 }, (_, i) => {
        const a = Math.PI / 6 + (Math.PI / 3) * i;
        return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
      }).join(' ');
      return (
        <svg width={s} height={s}>
          <polygon points={pts} fill={color} />
        </svg>
      );
    }
    case 'diamond': {
      const d = s / 2;
      return (
        <svg width={s} height={s}>
          <polygon points={`${d},0 ${s},${d} ${d},${s} 0,${d}`} fill={color} />
        </svg>
      );
    }
    default:
      return (
        <svg width={s} height={s}>
          <circle cx={s / 2} cy={s / 2} r={s / 2 - 1} fill={color} />
        </svg>
      );
  }
}

/* ---- main component ---- */

export default function GraphLegend() {
  return (
    <div
      style={{
        width: 160,
        background: 'rgba(255, 255, 255, 0.92)',
        borderRadius: 6,
        boxShadow: '0 1px 6px rgba(0,0,0,0.1)',
        padding: '8px 10px',
        userSelect: 'none',
        fontSize: 11,
        backdropFilter: 'blur(4px)',
        border: '1px solid rgba(0,0,0,0.06)',
      }}
    >
      <div style={{ fontWeight: 600, marginBottom: 4, color: '#333', fontSize: 11 }}>
        实体类型
      </div>
      {ENTITY_TYPES.map((type) => (
        <div
          key={type}
          style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}
        >
          <ShapeIcon shape={ENTITY_SHAPES[type]} color={ENTITY_COLORS[type]} size={10} />
          <span style={{ color: '#555', fontSize: 11, lineHeight: 1.3 }}>
            {ENTITY_TYPE_LABELS[type]}
          </span>
        </div>
      ))}
      <div
        style={{
          fontWeight: 600,
          marginTop: 6,
          marginBottom: 3,
          color: '#333',
          fontSize: 11,
        }}
      >
        关系类型
      </div>
      {RELATION_TYPES.map((type) => {
        const es = EDGE_STYLES[type];
        return (
          <div
            key={type}
            style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 2 }}
          >
            <svg width={20} height={12} style={{ flexShrink: 0 }}>
              <line
                x1={0} y1={6} x2={20} y2={6}
                stroke={es.stroke}
                strokeWidth={es.lineWidth ?? 1}
                strokeDasharray={es.lineDash?.join(',')}
                strokeLinecap="round"
              />
            </svg>
            <span style={{ color: '#555', fontSize: 10, lineHeight: 1.3 }}>
              {RELATION_LABELS[type]}
            </span>
          </div>
        );
      })}
    </div>
  );
}
