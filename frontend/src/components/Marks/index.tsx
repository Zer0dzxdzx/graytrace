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

/**
 * 深色底上的产品图标。横线用线路的蓝，斜杠和圆点用高危的红。
 * 画布 84×108，显示成 28×36 时 3 个单位正好是 1 个像素，横竖边不发虚。
 */
export function BrandMark() {
  return (
    <svg viewBox="45 26 84 108" role="img" aria-label="GrayTrace 图标">
      <path
        d="M45 46c0-11 9-20 20-20h46c12 0 20 13 13 23L104 80l21 31c7 10-1 23-13 23H65c-11 0-20-9-20-20V46Z"
        fill="#fff"
      />
      <path d="M60 56h30a12 12 0 0 1 0 24H60V56Z" fill="#10151c" />
      <path d="M60 92h27.5l8.2 12H60V92Z" fill="#0057d0" />
      <path d="M98.5 90l17 25" stroke="#d9201a" strokeWidth="12" strokeLinecap="round" />
      <circle cx="111" cy="44" r="9" fill="#d9201a" />
    </svg>
  );
}
