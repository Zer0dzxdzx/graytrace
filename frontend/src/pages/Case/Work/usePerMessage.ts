import { useState, type Dispatch, type SetStateAction } from 'react';

/** 只对眼前这一条有效的状态：换一条就回到开头的样子，再换回来也不会留着。 */
export function usePerMessage<T>(n: number, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState(initial);
  const [owner, setOwner] = useState(n);
  if (owner !== n) {
    setOwner(n);
    setValue(initial);
  }
  return [value, setValue];
}
