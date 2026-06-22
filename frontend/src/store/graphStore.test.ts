import { describe, it, expect, beforeEach } from 'vitest';
import { useGraphStore } from './graphStore';

function getState() {
  return useGraphStore.getState();
}

describe('graphStore', () => {
  beforeEach(() => {
    useGraphStore.setState({
      searchQuery: '',
      selectedEntityId: null,
      typeFilter: [],
      relationFilter: [],
      clusterEnabled: true,
    });
  });

  describe('initial state', () => {
    it('has empty searchQuery', () => {
      expect(getState().searchQuery).toBe('');
    });

    it('has null selectedEntityId', () => {
      expect(getState().selectedEntityId).toBeNull();
    });

    it('has empty typeFilter', () => {
      expect(getState().typeFilter).toEqual([]);
    });

    it('has empty relationFilter', () => {
      expect(getState().relationFilter).toEqual([]);
    });

    it('has clusterEnabled true', () => {
      expect(getState().clusterEnabled).toBe(true);
    });
  });

  describe('setSearchQuery', () => {
    it('updates searchQuery', () => {
      useGraphStore.getState().setSearchQuery('wx_');
      expect(getState().searchQuery).toBe('wx_');
    });

    it('clears searchQuery', () => {
      useGraphStore.getState().setSearchQuery('test');
      useGraphStore.getState().setSearchQuery('');
      expect(getState().searchQuery).toBe('');
    });
  });

  describe('selectEntity', () => {
    it('sets selectedEntityId', () => {
      useGraphStore.getState().selectEntity('e-1');
      expect(getState().selectedEntityId).toBe('e-1');
    });

    it('clears selectedEntityId with null', () => {
      useGraphStore.getState().selectEntity('e-1');
      useGraphStore.getState().selectEntity(null);
      expect(getState().selectedEntityId).toBeNull();
    });
  });

  describe('toggleTypeFilter', () => {
    it('adds type to filter', () => {
      useGraphStore.getState().toggleTypeFilter('account');
      expect(getState().typeFilter).toEqual(['account']);
    });

    it('removes type from filter when already present', () => {
      useGraphStore.getState().toggleTypeFilter('account');
      useGraphStore.getState().toggleTypeFilter('slang');
      useGraphStore.getState().toggleTypeFilter('account');
      expect(getState().typeFilter).toEqual(['slang']);
    });

    it('supports multiple types', () => {
      useGraphStore.getState().toggleTypeFilter('account');
      useGraphStore.getState().toggleTypeFilter('slang');
      useGraphStore.getState().toggleTypeFilter('link');
      expect(getState().typeFilter).toEqual(['account', 'slang', 'link']);
    });
  });

  describe('toggleRelationFilter', () => {
    it('adds relation type to filter', () => {
      useGraphStore.getState().toggleRelationFilter('lures_to');
      expect(getState().relationFilter).toEqual(['lures_to']);
    });

    it('removes relation type when already present', () => {
      useGraphStore.getState().toggleRelationFilter('lures_to');
      useGraphStore.getState().toggleRelationFilter('uses_tool');
      useGraphStore.getState().toggleRelationFilter('lures_to');
      expect(getState().relationFilter).toEqual(['uses_tool']);
    });
  });

  describe('clearFilters', () => {
    it('resets all filters and search', () => {
      useGraphStore.getState().setSearchQuery('test');
      useGraphStore.getState().toggleTypeFilter('account');
      useGraphStore.getState().toggleRelationFilter('lures_to');
      useGraphStore.getState().clearFilters();

      expect(getState().searchQuery).toBe('');
      expect(getState().typeFilter).toEqual([]);
      expect(getState().relationFilter).toEqual([]);
    });
  });

  describe('toggleCluster', () => {
    it('toggles clusterEnabled', () => {
      expect(getState().clusterEnabled).toBe(true);
      useGraphStore.getState().toggleCluster();
      expect(getState().clusterEnabled).toBe(false);
      useGraphStore.getState().toggleCluster();
      expect(getState().clusterEnabled).toBe(true);
    });
  });

  describe('resetGraphStore', () => {
    it('resets all state to initial values', () => {
      useGraphStore.getState().setSearchQuery('test');
      useGraphStore.getState().selectEntity('e-1');
      useGraphStore.getState().toggleTypeFilter('account');
      useGraphStore.getState().toggleRelationFilter('lures_to');
      useGraphStore.getState().toggleCluster();

      useGraphStore.getState().resetGraphStore();

      const s = getState();
      expect(s.searchQuery).toBe('');
      expect(s.selectedEntityId).toBeNull();
      expect(s.typeFilter).toEqual([]);
      expect(s.relationFilter).toEqual([]);
      expect(s.clusterEnabled).toBe(true);
    });
  });
});
