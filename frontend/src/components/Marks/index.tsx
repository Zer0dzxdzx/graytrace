import type { ReactNode } from 'react';
import type { RiskLevel } from '../../../../contracts/generated/types';
import { RISK_LEVEL_META, relationMeta, relationStrokes } from '../../constants/colors';

/** 风险等级：高危是红色标牌，中危是普通黑字，低危是次要文字，没评级就写「未评级」。 */
export function RiskLevelTag({ level }: { level?: RiskLevel | string | null }) {
  const meta = RISK_LEVEL_META[level as RiskLevel];
  return <span className={`wb-risk wb-risk--${meta ? level : 'none'}`}>{meta?.label ?? '未评级'}</span>;
}

/** 关系类型的一小段线，图案和图谱里的线一样。 */
export function RelationSwatch({ type, width = 28, height = 10 }: { type: string; width?: number; height?: number }) {
  return (
    <svg className="wb-swatch" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {relationStrokes(type, height).map((stroke, i) => {
        // 圆点线的端点往里收半个线宽，否则首尾的圆点会被裁掉
        const inset = stroke.strokeLinecap === 'round' ? height / 2 : 0;
        return <path key={i} d={`M${inset} ${height / 2}H${width - inset + 0.1}`} fill="none" {...stroke} />;
      })}
    </svg>
  );
}

/** 关系：一小段线 + 名称。children 接在名称后面，比如条数或置信度。 */
export function RelationTag({ type, children }: { type: string; children?: ReactNode }) {
  return (
    <span className="wb-relation">
      <RelationSwatch type={type} width={24} height={8} />
      {relationMeta(type).label}
      {children !== undefined ? <> {children}</> : null}
    </span>
  );
}

/** 0–1 的置信度，写成整数百分比。 */
export function Confidence({ value }: { value: number }) {
  return <span className="wb-num">{Number.isFinite(value) ? `${Math.round(value * 100)}%` : '—'}</span>;
}

interface QcMarkProps {
  passed: boolean;
  /** 刚刚做出的决定，当着用户的面画一遍 */
  draw?: boolean;
}

/** 质检结果：接得上原文是一段蓝线通到站，接不上是灰色虚线和一个叉。旁边必须有文字说明。 */
export function QcMark({ passed, draw = false }: QcMarkProps) {
  const stroke = draw ? { className: 'wb-draw', pathLength: 1 } : {};
  const circle = { cx: 53, cy: 11, r: 8.5, strokeWidth: 4.5 };
  return (
    <svg className={`wb-qc${draw ? ` wb-qc--draw wb-qc--${passed ? 'pass' : 'fail'}` : ''}`} width="64" height="22" viewBox="0 0 64 22" fill="none" aria-hidden="true">
      {passed ? (
        <>
          <path d="M0 11h52" stroke="var(--blue)" strokeWidth="8" {...stroke} />
          {/* 线还没到的时候，站是灰的，和还没轮到的步骤同一种灰。更浅的灰在选中的那一行上看不见 */}
          {draw ? <circle className="wb-wait" fill="var(--paper)" stroke="var(--shut)" {...circle} /> : null}
          <circle fill="var(--paper)" stroke="var(--ink)" {...circle} {...stroke} />
        </>
      ) : (
        <>
          <path d="M0 11h41" stroke="var(--shut)" strokeWidth="8" strokeDasharray="9 5" />
          <path d="m47 4 14 14" stroke="var(--ink)" strokeWidth="4.5" {...stroke} />
          <path d="M61 4 47 18" stroke="var(--ink)" strokeWidth="4.5" {...stroke} />
        </>
      )}
    </svg>
  );
}

/** 「做完了」的对勾，出现时一笔画出来。只用在刚按过的按钮旁边。 */
export function TickIcon() {
  return (
    <svg className="wb-tick" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="4" aria-hidden="true">
      <path className="wb-draw" pathLength={1} d="M2 12l6.5 6.5L20 5" />
    </svg>
  );
}

interface IconProps {
  size?: number;
}

export function ArrowIcon({ back = false, size = 19 }: IconProps & { back?: boolean }) {
  return (
    <svg className="wb-arrow" width={size} height={size} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true">
      <path d={back ? 'M20 11H3M10.5 3.5 3 11l7.5 7.5' : 'M2 11h17M11.5 3.5 19 11l-7.5 7.5'} />
    </svg>
  );
}

/** 关闭按钮和「没通过」共用的叉，按钮上要另外写 aria-label。 */
export function CrossIcon({ size = 19 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true">
      <path d="m3 3 16 16m0-16L3 19" />
    </svg>
  );
}

/** 深色底上的产品图标：原图标的黑色笔画改成白色，形状不变。 */
export function BrandMark() {
  return (
    <svg className="wb-brand-mark" viewBox="45 20 86 120" role="img" aria-label="GrayTrace 图标">
      <path d="M45 47c0-11 9-20 20-20h46c12 0 20 13 13 23L104 80l21 31c7 10-1 23-13 23H65c-11 0-20-9-20-20V47Z" fill="#fff" />
      <path d="M60 58h36c7 0 12 5 12 12s-5 12-12 12H60V58Z" fill="#10151c" />
      <path d="M61 99h40" stroke="#00f2ea" strokeWidth="11" strokeLinecap="round" />
      <path d="M99 83l20 29" stroke="#ef4444" strokeWidth="11" strokeLinecap="round" />
      <circle cx="112" cy="48" r="9" fill="#ef4444" />
    </svg>
  );
}
