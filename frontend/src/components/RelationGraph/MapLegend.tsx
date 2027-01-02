import type { ReactNode } from 'react';
import { isHighEntity } from '../../case/buildCase';
import type { CaseView } from '../../case/types';
import { relationMeta } from '../../constants/colors';
import { RelationSwatch } from '../Marks';
import type { LegendPick } from './match';
import { drawnEntities } from './sources';

interface Entry {
  pick: LegendPick;
  label: string;
  mark: ReactNode;
}

/** 图例只列这张图里真有的东西。 */
function entriesOf(view: CaseView): Entry[] {
  const drawn = drawnEntities(view);
  const shown = view.entities.filter(({ id }) => drawn.has(id));
  const types = [...new Set(view.relations.map(({ relationType }) => relationType))];
  return [
    ...(shown.some((entity) => isHighEntity(view, entity))
      ? [
          {
            pick: 'high' as const,
            label: '高危',
            mark: <i className="graph-key graph-key--high" />,
          },
        ]
      : []),
    ...(shown.some(({ messages }) => messages.length > 1)
      ? [
          {
            pick: 'shared' as const,
            label: '出现在多条',
            mark: <i className="graph-key graph-key--shared" />,
          },
        ]
      : []),
    ...types.map((type) => ({
      pick: `relation:${type}` as const,
      label: relationMeta(type).label,
      mark: <RelationSwatch type={type} />,
    })),
  ];
}

interface MapLegendProps {
  view: CaseView;
  picked: LegendPick | null;
  onPick: (pick: LegendPick | null) => void;
}

/** 图例。点一项，图上只留下它，别的变淡；再点一下还原。 */
function MapLegend({ view, picked, onPick }: MapLegendProps) {
  return (
    <ul className="graph-legend" aria-label="图例，点一项只看它">
      <li className="graph-legend__fixed">
        <i className="graph-key" />
        选中的出处
      </li>
      {entriesOf(view).map(({ pick, label, mark }) => (
        <li key={pick}>
          <button
            type="button"
            aria-pressed={pick === picked}
            onClick={() => onPick(pick === picked ? null : pick)}
          >
            {mark}
            <span>{label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export default MapLegend;
