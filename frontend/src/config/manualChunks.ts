const PACKAGES = '/node_modules/';

const REACT = new Set(['react', 'react-dom', 'scheduler', 'use-sync-external-store']);

/** 包名取最后一个 node_modules 后面那段：pnpm 的路径里会出现两次。不是外部包就返回 undefined。 */
function packageOf(id: string): string | undefined {
  const path = id.replaceAll('\\', '/');
  const at = path.lastIndexOf(PACKAGES);
  if (at < 0) return undefined;
  const [first, second] = path.slice(at + PACKAGES.length).split('/');
  return first.startsWith('@') ? `${first}/${second}` : first;
}

/** 外部包分两个文件打包。改自己的代码时，这两个文件不变，浏览器不用重新下载。 */
export function manualChunksForModule(id: string): string | undefined {
  const name = packageOf(id);
  if (name === undefined) return undefined;
  return REACT.has(name) ? 'vendor-react' : 'vendor';
}
