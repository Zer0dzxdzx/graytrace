/** 文件名里不能有的字符 */
const NOT_IN_NAMES = /[\\/:*?"<>|\r\n\t]+/g;

/** 在浏览器里直接生成一个文件，不经过服务器。 */
export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name.replace(NOT_IN_NAMES, ' ');
  link.click();
  // 有的浏览器过一会儿才真的去取
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
