import type { AnalysisCase } from '../api/cases';
import {
  decisionOn,
  isSameTarget,
  placeOf,
  type Change,
  type Decision,
  type Target,
} from './changes';

/** 做过的一步，可以撤销 */
export interface CaseStep {
  /** 第几步，从 1 起。同一步只认这个号 */
  order: number;
  target: Target;
  /** 「材料 3」「wx_****abc」 */
  what: string;
  /** 提示条上的话：「材料 3 已确认风险」 */
  label: string;
  /** 做这一步之前的判断 */
  before: Decision;
}

/** 已经显示出来、还没存上的一次改动 */
export interface Edit {
  /** 「材料 3」「撤销材料 3」「结案」 */
  what: string;
  change: Change;
  /** 没存上时再做一遍。返回 false 表示没有照做 */
  again: () => boolean;
  /** 这次改动对应的那一步 */
  step?: CaseStep;
  /** 这次改动是在撤销哪一步 */
  undoes?: CaseStep;
}

/** 还没存上的改动，和能撤销的步骤 */
export interface Edits {
  pending: Edit[];
  steps: CaseStep[];
}

export const NO_EDITS: Edits = { pending: [], steps: [] };

const isSameStep = (a: CaseStep | undefined, b: CaseStep | undefined) =>
  a !== undefined && a.order === b?.order;

/** 加一次改动：新的一步记下来，被撤销的那一步拿掉。 */
export function withEdit({ pending, steps }: Edits, edit: Edit): Edits {
  const left = steps.filter((step) => !isSameStep(step, edit.undoes));
  return { pending: [...pending, edit], steps: edit.step ? [...left, edit.step] : left };
}

/** 这次改动存上了。 */
export function withoutEdit({ pending, steps }: Edits, edit: Edit): Edits {
  return { pending: pending.filter((other) => other !== edit), steps };
}

/** 后面又改了同一处，或者已经撤销了。这一次没存上就不用再提，重试反而会盖掉后来的。 */
export function isOutdated({ pending }: Edits, edit: Edit): boolean {
  const place = placeOf(edit.change);
  return pending.some((other) => other !== edit && placeOf(other.change) === place);
}

/** 这次改动没存上，只退回它。saved 是服务器里现在的样子。 */
export function rolledBack(edits: Edits, edit: Edit, saved: AnalysisCase): Edits {
  const { step, undoes } = edit;
  // 要撤销它的那些也不用发了
  const pending = edits.pending.filter(
    (other) => other !== edit && !isSameStep(step, other.undoes),
  );
  const steps = edits.steps.filter((other) => !isSameStep(other, step));
  // 撤销没存上，那一步就还在；除非同一个对象更早的一步也撤销了
  const isUndoneAnyway = pending.some(
    (other) => other.undoes && undoes && isSameTarget(other.undoes.target, undoes.target),
  );
  if (undoes && !isUndoneAnyway) steps.push(undoes);
  return { pending, steps: rebased(steps, step ?? undoes, saved) };
}

/** 后面又改过同一个对象的那一步，撤销时要回到的是服务器里现在的判断。 */
function rebased(steps: CaseStep[], changed: CaseStep | undefined, saved: AnalysisCase) {
  const sorted = [...steps].sort((a, b) => a.order - b.order);
  const later = sorted.find(
    (other) => changed && other.order > changed.order && isSameTarget(other.target, changed.target),
  );
  return sorted.map((step) =>
    step === later ? { ...step, before: decisionOn(saved, step.target) } : step,
  );
}
