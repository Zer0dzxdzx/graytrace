import { shortTime } from '../../../case/time';
import type { CaseEntity, CaseMessage, CaseView } from '../../../case/types';
import { FAILED, VERDICT_WORDS } from '../../../case/words';
import { relationMeta } from '../../../constants/colors';
import { isByRules, templateChapters } from '../../../utils/report';
import type { Reviewed } from '../shared/reviewed';
import type { OwnChapters } from './chapters';

export interface Fact {
  name: string;
  lines: string[];
}

const named = ({ name, beside }: CaseEntity) => (beside ? `${name}（${beside}）` : name);

/** 报告引用了、但分析结果里没有的证据。 */
function missingEvidence({ snapshot }: CaseView, { main, more }: OwnChapters): string[] {
  const kept = new Set(snapshot.evidenceItems.map(({ id }) => id));
  const cited = [main, ...more].flatMap((chapter) => chapter?.section.evidenceIds ?? []);
  const missing = new Set(cited.filter((id) => !kept.has(id))).size;
  return missing > 0 ? [`还有 ${missing} 条证据找不到原文。`] : [];
}

function relationLines({ entities, relations }: Reviewed, n: number): string[] {
  const nameOf = (id: string) => entities.find((entity) => entity.id === id)!.name;
  return relations
    .filter(({ messages }) => messages.includes(n))
    .map(
      ({ sourceEntityId, relationType, targetEntityId }) =>
        `${nameOf(sourceEntityId)} ${relationMeta(relationType).label} ${nameOf(targetEntityId)}`,
    );
}

/** 一份报告里有的章由大模型写、有的由规则写时，要说清这一条是谁写的。 */
function writer({ snapshot }: CaseView, { main }: OwnChapters): string[] {
  const { count, all } = templateChapters(snapshot.report ?? { sections: [] });
  if (!main || count === 0 || all) return [];
  return [isByRules(main.section.body) ? '规则' : '大模型'];
}

/** 「看证据」里的内容：这条结论靠什么、什么时候判的。原话就在旁边，不再摘一遍。 */
export function factsOf(
  view: CaseView,
  reviewed: Reviewed,
  message: CaseMessage,
  own: OwnChapters,
): Fact[] {
  const { n, time, origin, verdict, judgedAt, isFailed } = message;
  const isHere = (entity: CaseEntity) => entity.messages.includes(n);
  const entities = reviewed.entities.filter(isHere);
  const isCleared = view.entities.some((entity) => entity.isRemoved && isHere(entity));
  const relations = relationLines(reviewed, n);
  const nothing = (words: string) => (isFailed ? FAILED : words);
  return [
    {
      name: '认出的对象',
      lines: [
        entities.map(named).join('、') || (isCleared ? '都人工去掉了' : nothing('没找到账号或群')),
      ],
    },
    { name: '连线', lines: relations.length > 0 ? relations : [nothing('没有连出关系')] },
    { name: '证据', lines: missingEvidence(view, own) },
    { name: '谁写的', lines: writer(view, own) },
    { name: '发出时间', lines: time ? [shortTime(time)] : [] },
    { name: '出处', lines: [origin ?? '没填出处'] },
    {
      name: '判断',
      lines: [
        [judgedAt && shortTime(judgedAt), VERDICT_WORDS[verdict!].log].filter(Boolean).join('，'),
      ],
    },
  ].filter(({ lines }) => lines.length > 0);
}
