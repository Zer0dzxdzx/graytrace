import { useEffect, useState } from 'react';
import { messageOf } from '../../utils/errors';

interface Read<T> {
  /** 没读出来是 null */
  data: T | null;
  problem: string | null;
  isLoading: boolean;
  retry: () => void;
}

/** 读一样东西。key 换了就重新读，旧的那份不再显示。read 要写在组件外面。 */
export function useRead<T>(read: (key: string) => Promise<T>, key = ''): Read<T> {
  const [state, setState] = useState<{ key: string; data: T | null; problem: string | null }>({
    key,
    data: null,
    problem: null,
  });
  const [isLoading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isOld = false;
    setLoading(true);
    read(key)
      .then((data) => ({ key, data, problem: null }))
      .catch((error: unknown) => ({ key, data: null, problem: messageOf(error, '请稍后再试') }))
      .then((result) => {
        if (isOld) return;
        setState(result);
        setLoading(false);
      });
    return () => {
      isOld = true;
    };
  }, [read, key, attempt]);

  const isCurrent = state.key === key;
  return {
    data: isCurrent ? state.data : null,
    problem: isCurrent ? state.problem : null,
    isLoading,
    retry: () => setAttempt((count) => count + 1),
  };
}
