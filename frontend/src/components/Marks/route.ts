type Point = readonly [x: number, y: number];

/**
 * 把折线变成带圆角的 SVG 路径。拐点请自己给成 45° 或 90°，radius 是圆角半径。
 * 相邻两段太短时圆角会自动缩小，不会画过头。
 */
export function routePath(points: Point[], radius = 22): string {
  let path = `M${points[0]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [from, corner, to] = [points[i - 1], points[i], points[i + 1]];
    const into = [corner[0] - from[0], corner[1] - from[1]];
    const out = [to[0] - corner[0], to[1] - corner[1]];
    const intoLength = Math.hypot(...into);
    const outLength = Math.hypot(...out);
    const cross = into[0] * out[1] - into[1] * out[0];
    const turn = Math.abs(Math.atan2(cross, into[0] * out[0] + into[1] * out[1]));
    // 直行的点不需要圆角，长度为 0 的段没有方向
    if (!intoLength || !outLength || turn < 0.01) {
      path += `L${corner}`;
      continue;
    }
    const cut = Math.min(radius * Math.tan(turn / 2), intoLength / 2, outLength / 2);
    const r = cut / Math.tan(turn / 2);
    path += `L${corner[0] - (into[0] / intoLength) * cut},${corner[1] - (into[1] / intoLength) * cut}`;
    path += `A${r},${r} 0 0 ${cross > 0 ? 1 : 0} ${corner[0] + (out[0] / outLength) * cut},${corner[1] + (out[1] / outLength) * cut}`;
  }
  return points.length > 1 ? `${path}L${points[points.length - 1]}` : path;
}
