import { relationMeta } from '../../constants/colors';
import { RelationSwatch } from '../Marks';
import type { MapModel } from './model';

/** 图例只列这张图里真有的东西。 */
function GraphLegend({ model, showLoose = false }: { model: MapModel; showLoose?: boolean }) {
  const types = [...new Set(model.data.relations.map((relation) => relation.relationType))];
  const facts = [...model.entities.values()].filter((item) => showLoose || item.relations.length > 0);

  return (
    <ul className="wb-legend" aria-label="图例">
      <li><i className="graph-key" />选中的出处</li>
      {types.map((type) => <li key={type}><RelationSwatch type={type} />{relationMeta(type).label}</li>)}
      {facts.some((item) => item.risk === 'high') ? <li><i className="wb-ring wb-ring--red" />高危</li> : null}
      {facts.some((item) => item.numbers.length > 1) ? <li><i className="graph-key graph-key--shared" />出自多条材料</li> : null}
    </ul>
  );
}

export default GraphLegend;
