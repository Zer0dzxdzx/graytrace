import { sharedAccounts } from '../../../case/buildCase';
import { isTraceable } from '../../../case/names';
import type { CaseMessage, CaseView, SharedAccounts } from '../../../case/types';
import NumberLinks from './NumberLinks';
import { hasCode } from './words';

/** 这条里的链接还出现在哪几条材料里。只剩星号的看不出是不是同一个，不算。 */
function sharedLinks({ entities }: CaseView, { n, entityIds }: CaseMessage): number[] {
  const mine = entities.filter(
    ({ id, type, valueMasked }) =>
      type === 'link' && entityIds.includes(id) && hasCode(valueMasked),
  );
  const names = new Set(mine.map(({ name }) => name));
  const others = entities
    .filter(({ name }) => names.has(name))
    .flatMap(({ messages }) => messages)
    .filter((other) => other !== n);
  return [...new Set(others)].sort((a, b) => a - b);
}

/** 这条里的账号都在同样几条里出现时不用写名字，不然要说清是哪个。 */
function whoIs({ names }: SharedAccounts, view: CaseView, { entityIds }: CaseMessage): string {
  const mine = new Set(
    view.entities
      .filter((entity) => entityIds.includes(entity.id) && isTraceable(entity))
      .map(({ name }) => name),
  );
  if (names.length < mine.size) return `${names.join('、')} `;
  return names.length > 1 ? `这 ${names.length} 个账号` : '这个账号';
}

interface SeenElsewhereProps {
  view: CaseView;
  message: CaseMessage;
  onPick: (n: number) => void;
}

/** 同一个账号、同一个链接还在哪几条里出现，和星号后面的代号是什么意思。 */
function SeenElsewhere({ view, message, onPick }: SeenElsewhereProps) {
  const links = sharedLinks(view, message);
  return (
    <>
      {sharedAccounts(view, message.n).map((shared, i) => (
        <p key={shared.others.join()} className="work-also">
          {whoIs(shared, view, message)}还出现在材料{' '}
          <NumberLinks numbers={shared.others} onPick={onPick} />
          {i === 0 ? '，多半是同一伙人在用。' : '。'}
        </p>
      ))}
      {links.length > 0 ? (
        <p className="work-also">
          这个链接还出现在材料 <NumberLinks numbers={links} onPick={onPick} />
          ，可能是同一批投放。
        </p>
      ) : null}
      {hasCode(message.text) ? (
        <p className="work-code">星号后面是代号：同一个号，代号相同。</p>
      ) : null}
    </>
  );
}

export default SeenElsewhere;
