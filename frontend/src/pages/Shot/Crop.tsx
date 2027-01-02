import type { CSSProperties } from 'react';
import type { Box } from '../../utils/chatBubbles';

interface CropProps {
  picture: { url: string; width: number; height: number };
  box: Box;
  label: string;
}

/** 太窄的气泡不放得特别大，字号才和别的差不多 */
const NARROWEST = 0.56;

/** 从截图里露出一块，对着它改字。 */
function Crop({ picture, box, label }: CropProps) {
  const { url, width, height } = picture;
  const at = (start: number, size: number, whole: number) =>
    whole > size ? (start / (whole - size)) * 100 : 0;
  const style: CSSProperties = {
    width: `${Math.min(1, box.width / (width * NARROWEST)) * 100}%`,
    aspectRatio: `${box.width} / ${box.height}`,
    backgroundImage: `url(${url})`,
    backgroundSize: `${(width / box.width) * 100}% auto`,
    backgroundPosition: `${at(box.x, box.width, width)}% ${at(box.y, box.height, height)}%`,
  };
  return (
    <div className="shot-crop">
      <div role="img" aria-label={label} style={style} />
    </div>
  );
}

export default Crop;
