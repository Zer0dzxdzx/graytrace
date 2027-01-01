import { create } from 'zustand';
import type { EntityType, RelationType } from '../../../contracts/generated/types';

interface GraphState {
  searchQuery: string;
  selectedEntityId: string | null;
  typeFilter: EntityType[];
  relationFilter: RelationType[];
  timeRange: [string, string] | null;
  pinnedEntityIds: string[];

  setSearchQuery: (q: string) => void;
  selectEntity: (id: string | null) => void;
  toggleTypeFilter: (t: EntityType) => void;
  toggleRelationFilter: (r: RelationType) => void;
  clearFilters: () => void;
  resetGraphStore: () => void;
  setTimeRange: (range: [string, string] | null) => void;
  setPinnedEntityIds: (ids: string[]) => void;
}

const initialState = {
  searchQuery: '',
  selectedEntityId: null as string | null,
  typeFilter: [] as EntityType[],
  relationFilter: [] as RelationType[],
  timeRange: null as [string, string] | null,
  pinnedEntityIds: [] as string[],
};

export const useGraphStore = create<GraphState>((set) => ({
  ...initialState,

  setSearchQuery: (q) => set({ searchQuery: q }),

  selectEntity: (id) => set({ selectedEntityId: id }),

  toggleTypeFilter: (t) =>
    set((s) => ({
      typeFilter: s.typeFilter.includes(t)
        ? s.typeFilter.filter((v) => v !== t)
        : [...s.typeFilter, t],
    })),

  toggleRelationFilter: (r) =>
    set((s) => ({
      relationFilter: s.relationFilter.includes(r)
        ? s.relationFilter.filter((v) => v !== r)
        : [...s.relationFilter, r],
    })),

  clearFilters: () =>
    set({
      searchQuery: '',
      typeFilter: [],
      relationFilter: [],
      timeRange: null,
    }),

  resetGraphStore: () => set(initialState),

  setTimeRange: (range) => set({ timeRange: range }),

  setPinnedEntityIds: (ids) => set({ pinnedEntityIds: ids }),
}));
