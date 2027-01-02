import type {
  CollectorItem,
  CollectorRun,
  CollectorSource,
  CollectorSources,
} from '../../api/collectors';

/** 这一天的批次是编的样例，和 data/samples/v0 里标着 simulated 的一样，只用来演示流程。页面上处处写明「模拟」 */
const DEMO_DATE = '2026-06-07';

export const isDemo = (date: string) => date === DEMO_DATE;

interface SourceWords {
  name: string;
  about: string;
  /** 聊天记录的主人或平台要先同意 */
  needsConsent?: boolean;
}

const WORDS: Record<string, SourceWords> = {
  telegram_export: { name: 'Telegram 导出', about: '用户自己导出的聊天记录', needsConsent: true },
  x_api: { name: 'X 搜索', about: '官方搜索接口，要申请密钥', needsConsent: true },
  forum_rss: { name: '论坛订阅', about: '公开 RSS，先查 robots.txt' },
  urlhaus: { name: 'URLhaus', about: '公开的恶意网址名单，网址会打码' },
  cert: { name: 'CERT 通告', about: '公开通告，只存标题和网址' },
  threathunter: { name: 'ThreatHunter', about: '公开文章，存标题和摘要' },
};

/** 演示批次里，内容照哪个平台的样子编的 */
const DEMO_LOOKS: Record<string, string> = {
  telegram_export: 'Telegram',
  x_api: 'X',
  forum_rss: '论坛',
};

/** 服务器新加的来源还没有短名字，就用它自己的。 */
export const wordsOf = ({ key, label, complianceNote }: CollectorSource): SourceWords =>
  WORDS[key] ?? { name: label, about: complianceNote };

const nameOf = (key: string) => WORDS[key]?.name ?? key;

/** 一条内容是从哪来的。 */
export function originOf(date: string, { collection: { sourcePlatform } }: CollectorItem): string {
  if (!isDemo(date)) return nameOf(sourcePlatform);
  const look = DEMO_LOOKS[sourcePlatform] ?? sourcePlatform;
  // 中文和英文之间空一格
  return `模拟：${look}${/\w$/.test(look) ? ' ' : ''}格式`;
}

/** 列表里的一行：有几条备用样本，用了哪些来源。 */
export function summaryOf({ date, sources, fallbackCount }: CollectorRun): string {
  const keys = Object.keys(sources);
  if (isDemo(date)) return `模拟：${keys.map((key) => DEMO_LOOKS[key] ?? key).join('、')}`;
  return [fallbackCount > 0 ? `${fallbackCount} 条备用样本` : '', keys.map(nameOf).join('、')]
    .filter(Boolean)
    .join('，');
}

/** 采集脚本写的状态（scripts/collect.py），采到了的不用说 */
const TROUBLES: Record<string, string> = {
  ok_fallback: '没采到内容',
  ok_partial: '只采到一部分',
  empty: '没有采到内容',
  http_error: '没连上，没有采',
  parse_error: '发来的内容读不懂，没有采',
  skipped: '这次没有采',
};

/** 哪些来源没采全，一个来源一句。 */
export function troublesOf({ sources }: CollectorRun): string[] {
  return Object.entries(sources)
    .filter(([, status]) => status !== 'ok')
    .map(([key, status]) => `${nameOf(key)} ${TROUBLES[status] ?? `没采全（${status}）`}。`);
}

/** 公开来源只存标题、网址和摘要，没有聊天内容可以分析。 */
export function isReadOnly({ sources }: CollectorRun, { publicOsint }: CollectorSources): boolean {
  const open = new Set(publicOsint.map(({ key }) => key));
  return Object.keys(sources).every((key) => open.has(key));
}

/** 真的公开来源在前，演示的在后；同一种里新的在前。 */
export const sortRuns = (runs: CollectorRun[]) =>
  [...runs].sort(
    (a, b) => Number(isDemo(a.date)) - Number(isDemo(b.date)) || b.date.localeCompare(a.date),
  );

export interface ItemGroup {
  /** 一模一样的几条 */
  items: CollectorItem[];
  /** 来源没采到，这是顶上的备用样本 */
  isBackup: boolean;
}

/** 能读的在前，整句都打了码的在后，备用样本最后。一模一样的合成一行。 */
export function groupItems(items: CollectorItem[], { sources }: CollectorRun): ItemGroup[] {
  const groups = new Map<string, ItemGroup>();
  for (const item of items) {
    const { sourcePlatform } = item.collection;
    const key = `${sourcePlatform}\n${item.content}`;
    const group = groups.get(key) ?? {
      items: [],
      isBackup: sources[sourcePlatform] === 'ok_fallback',
    };
    groups.set(key, { ...group, items: [...group.items, item] });
  }
  const order = ({ items: [item], isBackup }: ItemGroup) =>
    isBackup ? 2 : Number(item.content.includes('****'));
  return [...groups.values()].sort((a, b) => order(a) - order(b));
}
