import { useEffect } from 'react';

/** 从别的标签页回到这一页时做一次。别处可能刚改过，这里还是旧的。 */
export function useOnReturn(action: () => void): void {
  useEffect(() => {
    const check = () => {
      if (document.visibilityState === 'visible') action();
    };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [action]);
}
