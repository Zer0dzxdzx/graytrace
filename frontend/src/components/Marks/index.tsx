import { relationStrokes } from '../../constants/colors';

/** 关系类型的一小段线，图案和图谱里的线一样。 */
export function RelationSwatch({ type }: { type: string }) {
  return (
    <svg width="26" height="9" viewBox="0 0 26 9" aria-hidden="true">
      {relationStrokes(type, 9).map((stroke, i) => {
        // 圆点线的端点往里收半个线宽，否则首尾的圆点会被裁掉
        const inset = stroke.strokeLinecap === 'round' ? 4.5 : 0;
        return <path key={i} d={`M${inset} 4.5H${26 - inset}`} fill="none" {...stroke} />;
      })}
    </svg>
  );
}

export function ArrowIcon({ back = false }: { back?: boolean }) {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 22 22"
      fill="none"
      stroke="currentColor"
      strokeWidth="3.4"
      aria-hidden="true"
    >
      <path d={back ? 'M20 11H3M10.5 3.5 3 11l7.5 7.5' : 'M2 11h17M11.5 3.5 19 11l-7.5 7.5'} />
    </svg>
  );
}

/** 深色底上的产品图标：原图标的黑色笔画改成白色，形状不变。 */
export function BrandMark() {
  return (
    <svg viewBox="45 20 86 120" role="img" aria-label="GrayTrace 图标">
      <path
        d="M45 47c0-11 9-20 20-20h46c12 0 20 13 13 23L104 80l21 31c7 10-1 23-13 23H65c-11 0-20-9-20-20V47Z"
        fill="#fff"
      />
      <path d="M60 58h36c7 0 12 5 12 12s-5 12-12 12H60V58Z" fill="#10151c" />
      <path d="M61 99h40" stroke="#00f2ea" strokeWidth="11" strokeLinecap="round" />
      <path d="M99 83l20 29" stroke="#ef4444" strokeWidth="11" strokeLinecap="round" />
      <circle cx="112" cy="48" r="9" fill="#ef4444" />
    </svg>
  );
}
