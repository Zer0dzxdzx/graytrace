import { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import type { Graph } from '@antv/g6';
import type { Entity, Relation, EvidenceItem } from '../../../../contracts/generated/types';
import GraphToolbar from './GraphToolbar';
import GraphCanvas from './GraphCanvas';
import GraphLegend from './GraphLegend';
import NodeDetailDrawer from './NodeDetailDrawer';
import { useGraphInteractions } from './useGraphInteractions';
import { useGraphStore } from '../../store/graphStore';

interface RelationGraphProps {
  entities: Entity[];
  relations: Relation[];
  evidenceItems: EvidenceItem[];
  reportId?: string;
}

export default function RelationGraph({
  entities = [],
  relations = [],
  evidenceItems = [],
  reportId,
}: RelationGraphProps) {
  const [graph, setGraph] = useState<Graph | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<Entity | null>(null);

  const timeRange = useGraphStore((s) => s.timeRange);

  const evidenceMap = useMemo(() => {
    const map = new Map<string, EvidenceItem>();
    for (const item of evidenceItems) {
      map.set(item.id, item);
    }
    return map;
  }, [evidenceItems]);

  // Compute entity IDs filtered by time range
  const timeFilteredEntityIds = useMemo(() => {
    if (!timeRange) return null;
    const [start, end] = timeRange;
    const startTime = new Date(start).getTime();
    const endTime = new Date(end).getTime();
    const evidenceInRange = new Set<string>();
    for (const ev of evidenceItems) {
      const ts = new Date(ev.createdAt).getTime();
      if (!isNaN(ts) && ts >= startTime && ts <= endTime) {
        evidenceInRange.add(ev.id);
      }
    }
    if (evidenceInRange.size === 0) return new Set<string>();
    const ids = new Set<string>();
    for (const entity of entities) {
      if (entity.evidenceIds.some((eid) => evidenceInRange.has(eid))) {
        ids.add(entity.id);
      }
    }
    return ids;
  }, [timeRange, evidenceItems, entities]);

  const handleGraphReady = useCallback((g: Graph) => {
    setGraph(g);
  }, []);

  const handleNodeClick = useCallback((entity: Entity) => {
    setSelectedEntity(entity);
    setDrawerOpen(true);
  }, []);

  const handleCloseDrawer = useCallback(() => {
    setDrawerOpen(false);
  }, []);

  // Keyboard shortcuts (Ctrl+F/Escape/zoom) — GraphToolbar handles Ctrl+F focus internally
  useGraphInteractions(graph);

  // Sync drawer with store-driven selection (e.g. toolbar search → selectEntity)
  const storeSelectedId = useGraphStore((s) => s.selectedEntityId);
  const prevStoreIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (
      storeSelectedId &&
      storeSelectedId !== prevStoreIdRef.current &&
      storeSelectedId !== selectedEntity?.id
    ) {
      const entity = entities.find((e) => e.id === storeSelectedId);
      if (entity) {
        setSelectedEntity(entity);
        setDrawerOpen(true);
      }
    }
    prevStoreIdRef.current = storeSelectedId;
  }, [storeSelectedId, entities, selectedEntity?.id]);

  return (
    <>
      <GraphToolbar
        entities={entities}
        nodeCount={entities.length}
        edgeCount={relations.length}
      />
      <div style={{ position: 'relative', width: '100%' }}>
        <div style={{ position: 'absolute', top: 16, left: 12, zIndex: 10 }}>
          <GraphLegend />
        </div>
        <GraphCanvas
          entities={entities}
          relations={relations}
          timeFilteredEntityIds={timeFilteredEntityIds}
          onNodeClick={handleNodeClick}
          onGraphReady={handleGraphReady}
        />
      </div>
      <NodeDetailDrawer
        entity={selectedEntity}
        evidenceMap={evidenceMap}
        reportId={reportId}
        open={drawerOpen}
        onClose={handleCloseDrawer}
      />
    </>
  );
}
