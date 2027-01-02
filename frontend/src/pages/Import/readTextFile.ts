import { parseText } from './batch';
import { addText, useDraft } from './draft';

const MAX_BYTES = 2 * 1024 * 1024;

/** 老软件导出的多是 GBK，按 UTF-8 读会变成乱码 */
const ENCODINGS = ['utf-8', 'gb18030'];

function textOf(bytes: ArrayBuffer): string {
  for (const encoding of ENCODINGS) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {
      // 不是这一种，换下一种
    }
  }
  throw new Error('这个文件的文字认不出来，另存为 UTF-8 再试。');
}

/** 把 JSON 或 TXT 文件读进框里。读不了会抛错，message 给人看。 */
export async function readTextFile(file: File): Promise<void> {
  const isJsonFile = /\.json$/i.test(file.name);
  if (!isJsonFile && !/\.txt$/i.test(file.name))
    throw new Error('这种文件读不了。这里收图片、JSON 和 TXT。');
  if (file.size > MAX_BYTES) throw new Error('这个文件太大了，一次最多 200 条，分几次放进来。');
  const text = textOf(await file.arrayBuffer());
  const { items, isJson } = parseText(text);
  if (items.length === 0) throw new Error('这个文件里没有内容。');
  if (isJson) useDraft.setState({ file: { name: file.name, items } });
  else if (isJsonFile) throw new Error('这个文件读不出来，要写成 [{"content": "原话"}] 这样。');
  else addText(text);
}
