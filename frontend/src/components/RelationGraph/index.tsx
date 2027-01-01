import { useEffect, useMemo, useState } from 'react';
import Fold from '../Fold';
import Section from '../Section';
import { useGraphStore } from '../../store/graphStore';
import GraphCanvas from './GraphCanvas';
import GraphLegend from './GraphLegend';
import GraphToolbar, { GraphFilter } from './GraphToolbar';
import { isFiltering, selectSources, type MapModel } from './model';
import type { PickKind, PickView } from './usePick';
import './style.css';

interface RelationGraphProps {
  model: MapModel;
  view: PickView | null;
  onPick: (kind: PickKind, id: string) => void;
  onClear: () => void;
}

/** 关系图谱：查找、筛选、线路图和图例。选中的内容由页面上的原文条显示。 */
function RelationGraph({ model, view, onPick, onClear }: RelationGraphProps) {
  const query = useGraphStore((s) => s.searchQuery);
  const types = useGraphStore((s) => s.typeFilter);
  const relationTypes = useGraphStore((s) => s.relationFilter);
  const timeRange = useGraphStore((s) => s.timeRange);
  const clearFilters = useGraphStore((s) => s.clearFilters);
  const [showLoose, setShowLoose] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const filter = useMemo(() => ({ query, types, relationTypes, timeRange, showLoose }), [query, types, relationTypes, timeRange, showLoose]);
  const sources = useMemo(() => selectSources(model, filter), [model, filter]);
  const filtering = isFiltering(filter);
  const looseCount = [...model.entities.values()].filter((facts) => facts.relations.length === 0).length;
  const relationCount = sources.reduce((sum, source) => sum + source.relations.length, 0);

  // 筛选只在这一页有效，离开就清掉
  useEffect(() => clearFilters, [clearFilters]);

  return (
    <Section
      title="关系图谱"
      className="graph"
      extra={model.entities.size > 0 ? (
        <GraphToolbar model={model} onPick={(id) => onPick('entity', id)} filterOpen={filterOpen} onToggleFilter={() => setFilterOpen(!filterOpen)} />
      ) : null}
    >
      <div
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          clearFilters();
          onClear();
        }}
      >
        <Fold open={filterOpen}><GraphFilter model={model} /></Fold>
        {filtering ? (
          <p className="graph-status" role="status">
            {sources.length > 0 ? `筛出 ${sources.length} 条材料，${relationCount} 条关系。` : '没有符合条件的实体或关系。'}
            <button type="button" className="wb-link" onClick={clearFilters}>清除筛选</button>
          </p>
        ) : null}

        {sources.length > 0 ? <GraphCanvas model={model} sources={sources} view={view} onPick={onPick} legend={<GraphLegend model={model} showLoose={showLoose} />} /> : null}
        {sources.length === 0 && !filtering ? <p className="wb-note">暂无实体数据</p> : null}

        {looseCount > 0 ? (
          <p className="graph-loose">
            {`${looseCount} 个实体没有连出关系${showLoose ? '，已画在各自的材料旁边。' : '，没有画在图上。'}`}
            <button type="button" className="wb-link" aria-pressed={showLoose} onClick={() => setShowLoose(!showLoose)}>
              {showLoose ? '不画它们' : '也画出来'}
            </button>
          </p>
        ) : null}
      </div>
    </Section>
  );
}

export default RelationGraph;
