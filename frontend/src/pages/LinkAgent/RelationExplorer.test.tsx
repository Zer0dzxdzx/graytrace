import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Entity, Relation } from '../../../../contracts/generated/types';
import RelationExplorer from './RelationExplorer';

describe('RelationExplorer', () => {
  it('keeps relations visible when one endpoint entity is missing', () => {
    const entities: Entity[] = [
      {
        id: 'entity-1',
        type: 'account',
        valueMasked: 'wx_****lead',
        confidence: 0.92,
        evidenceIds: [],
      },
    ];
    const relations: Relation[] = [
      {
        id: 'relation-1',
        sourceEntityId: 'entity-1',
        targetEntityId: 'missing-target',
        relationType: 'lures_to',
        confidence: 0.86,
        evidenceIds: [],
      },
    ];

    render(<RelationExplorer entities={entities} relations={relations} />);

    expect(screen.getByText('1 种关系 · 1 条连接')).toBeInTheDocument();
    expect(screen.getByText('wx_****lead')).toBeInTheDocument();
    expect(screen.getByText('missing-target')).toBeInTheDocument();
    expect(screen.getByText('缺失')).toBeInTheDocument();
    expect(screen.queryByText('暂无关系数据')).not.toBeInTheDocument();
    expect(screen.queryByText('无匹配关系')).not.toBeInTheDocument();
  });
});
