import { isHighEntity } from '../../../case/buildCase';
import type { CaseEntity, CaseMessage, CaseView } from '../../../case/types';
import { FAILED, waitingWord } from '../../../case/words';
import type { MapLayout, MapSource } from '../../../components/RelationGraph/layout';
import { seeElsewhere } from '../../../components/RelationGraph/sources';
import type { Reviewed } from '../shared/reviewed';

/** 材料比这多时，没写进报告的就不画了，不然图上大半是灰的 */
const SHOW_ALL_UP_TO = 12;
/** 没连出关系也要画出来的对象 */
const WORTH_DRAWING = ['account', 'contact', 'group', 'link'];

const isWorthDrawing = ({ type }: CaseEntity) => WORTH_DRAWING.includes(type);

export interface ReportSources {
  sources: MapSource[];
  entities: Map<string, { name: string; beside: string; isHigh: boolean }>;
  /** 没写进报告的材料，画成灰的 */
  quiet: Set<number>;
  /** 没写进报告、也没画出来的有几条 */
  hidden: number;
}

/** 灰色的站为什么是灰的 */
function quietNote(message: CaseMessage): string {
  const { verdict, top } = message;
  if (verdict) return verdict === 'falseAlarm' ? '误报' : '看过';
  return top ? '没确认' : waitingWord(message);
}

/**
 * 确认过的每条材料下面画什么。每条关系、每个没连出关系的对象都只画一次：
 * 画在它出自的第一条确认过的材料下面，别的材料上写「见材料 N」。
 */
function confirmedSources(view: CaseView, { confirmed, entities, relations }: Reviewed) {
  const inReport = new Set(confirmed.map(({ n }) => n));
  const homeOf = ({ messages }: { messages: number[] }) => messages.find((n) => inReport.has(n));
  const homes = new Map(relations.map((relation) => [relation.id, homeOf(relation)]));

  /** 对象画在了哪条材料下面 */
  const places = new Map<string, number>();
  for (const { id, sourceEntityId, targetEntityId } of relations) {
    const home = homes.get(id);
    for (const end of [sourceEntityId, targetEntityId])
      if (home !== undefined && !places.has(end)) places.set(end, home);
  }
  const loose = entities.filter((entity) => isWorthDrawing(entity) && !places.has(entity.id));
  for (const entity of loose) {
    const home = homeOf(entity);
    if (home !== undefined) places.set(entity.id, home);
  }

  const noteFor = ({ n, isFailed }: CaseMessage): string => {
    if (isFailed) return FAILED;
    const mine = entities.filter((entity) => isWorthDrawing(entity) && entity.messages.includes(n));
    const known = mine.find(({ isVague }) => !isVague);
    if (known) return seeElsewhere(known, places.get(known.id)!);
    if (mine.length > 0) return '有个群，没写名字';
    const hasRemoved = view.entities.some(
      (entity) => isWorthDrawing(entity) && entity.isRemoved && entity.messages.includes(n),
    );
    return hasRemoved ? '对象都去掉了' : '没找到账号或群';
  };

  return new Map(
    confirmed.map((message): [number, MapSource] => [
      message.n,
      {
        number: message.n,
        relations: relations
          .filter(({ id }) => homes.get(id) === message.n)
          .map(({ id, sourceEntityId: source, targetEntityId: target, relationType: type }) => ({
            id,
            source,
            target,
            type,
          })),
        loose: loose.filter(({ id }) => places.get(id) === message.n).map(({ id }) => id),
        note: noteFor(message),
      },
    ]),
  );
}

/** 确认过的材料连出了什么。没写进报告的只留一个灰色的站。 */
export function reportSources(view: CaseView, reviewed: Reviewed): ReportSources {
  const confirmed = confirmedSources(view, reviewed);
  const shown = view.messages.filter(
    ({ n }) => confirmed.has(n) || view.messages.length <= SHOW_ALL_UP_TO,
  );
  return {
    sources: shown.map(
      (message) =>
        confirmed.get(message.n) ?? {
          number: message.n,
          relations: [],
          note: quietNote(message),
        },
    ),
    entities: new Map(
      reviewed.entities.map((entity) => [
        entity.id,
        { name: entity.name, beside: entity.beside, isHigh: isHighEntity(view, entity) },
      ]),
    ),
    quiet: new Set(shown.filter(({ n }) => !confirmed.has(n)).map(({ n }) => n)),
    hidden: view.messages.length - shown.length,
  };
}

/** 图上从哪里到哪里的一段 */
export interface Slice {
  top: number;
  bottom: number;
}

/** 收起时：横着排的露两行，竖着排的露这么高 */
const ROWS_WHEN_FOLDED = 2;
const TALL_WHEN_FOLDED = 760;

/** 大图切成几段画。只在两行之间、两条材料之间切，不从名字中间断开，打印时也就不会断在两页。 */
export function slicesOf(
  { rows, vertical, messages, height }: MapLayout,
  isFolded: boolean,
): Slice[] {
  if (vertical) {
    const next = isFolded ? messages.find(({ from }) => from[1] > TALL_WHEN_FOLDED) : undefined;
    return [{ top: 0, bottom: next ? next.from[1] - 30 : height }];
  }
  const all = rows.map((bottom, i) => ({ top: rows[i - 1] ?? 0, bottom: bottom + 4 }));
  return isFolded ? all.slice(0, ROWS_WHEN_FOLDED) : all;
}
