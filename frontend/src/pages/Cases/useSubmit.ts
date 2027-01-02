import { useState } from 'react';
import { messageOf } from '../../utils/errors';

/** 点了保存、删除以后：正在做的时候不能再点；没成就写出原因，可以再点一次。 */
export function useSubmit(action: () => Promise<void>) {
  const [isBusy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(messageOf(error, '请稍后再试'));
      setBusy(false);
    }
  }

  return { isBusy, problem, submit };
}
