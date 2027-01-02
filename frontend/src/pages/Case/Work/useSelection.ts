import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { firstToDo } from '../../../case/buildCase';
import type { CaseMessage, CaseView } from '../../../case/types';

export type Look = 'map' | 'list';

interface Selection {
  message: CaseMessage;
  look: Look;
  pick: (n: number) => void;
  setLook: (look: Look) => void;
}

/** 选中哪条材料、看地图还是列表，都写在地址里，刷新、后退、发给别人都是同一条。地址里没写就从第一条要判的看起。 */
export function useSelection({ messages, ...rest }: CaseView): Selection {
  const [search, setSearch] = useSearchParams();
  const [first] = useState(() => firstToDo({ messages, ...rest })!.n);
  const asked = messages.find(({ n }) => String(n) === search.get('m'));

  function change(key: string, value: string | null) {
    setSearch(
      (old) => {
        const next = new URLSearchParams(old);
        if (value === null) next.delete(key);
        else next.set(key, value);
        return next;
      },
      { replace: true },
    );
  }

  return {
    message: asked ?? messages[first - 1],
    look: search.get('view') === 'list' ? 'list' : 'map',
    pick: (n) => change('m', String(n)),
    setLook: (look) => change('view', look === 'list' ? 'list' : null),
  };
}
