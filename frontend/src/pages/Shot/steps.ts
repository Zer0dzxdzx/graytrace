import { dropName, isOpen, joinLines, keptOf, splitLine, type Line } from './lines';
import { useShot } from './shotStore';

/** 人做的每一步：换一条看、改字、定字、去掉、放回、拆开、接起来、撤销。 */
const { getState: get, setState: set } = useShot;

const swap = (line: Line) => get().lines.map((each) => (each.id === line.id ? line : each));

export const pick = (id: number) => set({ pickedId: id });

/** 打字时改的，不算能撤销的一步。再撤销就会丢掉刚打的字，所以前一步也不能撤销了 */
export const retype = (line: Line) => set({ lines: swap(line), done: null });

/** 做完一步，写一句做了什么，还能撤销回去。 */
function change(text: string, lines: Line[], pickedId = get().pickedId) {
  const before = { lines: get().lines, pickedId: get().pickedId };
  set({ lines, pickedId, done: { text, before } });
}

export function undo() {
  const { done } = get();
  if (done) set({ ...done.before, done: null });
}

/** 这一条的字定了，接着看下一处没核对的 */
export function finish(line: Line, n: number) {
  const lines = swap(line);
  const kept = keptOf(lines);
  const following = [...kept.slice(n), ...kept.slice(0, n - 1)];
  const next = isOpen(line) ? line : (following.find(isOpen) ?? line);
  change(isOpen(line) ? '这个字定了' : `材料 ${n} 核对好了`, lines, next.id);
}

export function drop(line: Line, n: number) {
  const lines = swap({ ...line, isDropped: true });
  const kept = keptOf(lines);
  // 接着看还没核对的；都核对过了，就看补上来的那条
  const next = kept.find(isOpen) ?? kept[n - 1] ?? kept[n - 2];
  change(`不要第 ${n} 条`, lines, next?.id);
}

export const putBack = (line: Line) =>
  change('放回来了', swap({ ...line, isDropped: false }), line.id);

export const split = (line: Line, n: number, at: number) =>
  change(`第 ${n} 条拆成了两条`, splitLine(get().lines, line, at));

export const join = (before: Line, line: Line, n: number) =>
  change(`第 ${n} 条接到了第 ${n - 1} 条后面`, joinLines(get().lines, before, line), before.id);

export const takeOffName = (name: string) =>
  change(`去掉了「${name}」`, dropName(get().lines, name));
