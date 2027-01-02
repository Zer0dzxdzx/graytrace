import { useMemo, useState } from 'react';
import type { CaseView } from '../../../case/types';
import { matchMap, type LegendPick, type MapMatch } from '../../../components/RelationGraph/match';
import { drawnEntities } from '../../../components/RelationGraph/sources';

interface Finder {
  query: string;
  setQuery: (query: string) => void;
  legend: LegendPick | null;
  setLegend: (pick: LegendPick | null) => void;
  /** 什么都没找时是 null */
  match: MapMatch | null;
  /** 图例后面那句：「找到 3 个，1 个只在列表里」 */
  note: string;
  /** 找到的材料里，n 后面的那一条；到头了从第一条再来 */
  nextFound: (n: number) => number | undefined;
  clear: () => void;
}

function noteOn(view: CaseView, match: MapMatch | null): string {
  if (!match) return '';
  if (match.entities.size === 0) return '没有找到，换个词试试';
  const drawn = drawnEntities(view);
  const hidden = [...match.entities].filter((id) => !drawn.has(id)).length;
  return `找到 ${match.entities.size} 个${hidden > 0 ? `，${hidden} 个只在列表里` : ''}`;
}

/** 搜索框和图例一起找，地图上只留下找到的。 */
export function useFinder(view: CaseView): Finder {
  const [query, setQuery] = useState('');
  const [legend, setLegend] = useState<LegendPick | null>(null);
  const match = useMemo(() => matchMap(view, query, legend), [view, query, legend]);

  return {
    query,
    setQuery,
    legend,
    setLegend,
    match,
    note: noteOn(view, match),
    nextFound: (n) => {
      const found = [...(match?.messages ?? [])].sort((a, b) => a - b);
      return found.find((other) => other > n) ?? found[0];
    },
    clear: () => {
      setQuery('');
      setLegend(null);
    },
  };
}
