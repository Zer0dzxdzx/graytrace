/** 文件里写的时间可能是秒或毫秒，分界和后端（pydantic）一样。认不出来是 null。 */
export function isoTime(time: string): string | null {
  const stamp = /^\d+(\.\d+)?$/.test(time)
    ? Number(time) * (Number(time) > 2e10 ? 1 : 1000)
    : Date.parse(time);
  return Number.isNaN(stamp) ? null : new Date(stamp).toISOString();
}

/** 「1 月 2 日 09:12」，按本地时区。 */
export function shortTime(value: string | Date): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
