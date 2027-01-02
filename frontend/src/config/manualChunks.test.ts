import { describe, expect, it } from 'vitest';
import { manualChunksForModule } from './manualChunks';

describe('manualChunksForModule', () => {
  it('keeps local source modules inside the app chunk', () => {
    expect(manualChunksForModule('/repo/frontend/src/App.tsx')).toBeUndefined();
  });

  it('groups React runtime packages into a stable vendor chunk', () => {
    expect(manualChunksForModule('/repo/frontend/node_modules/react/index.js')).toBe(
      'vendor-react',
    );
    expect(manualChunksForModule('/repo/frontend/node_modules/react-dom/client.js')).toBe(
      'vendor-react',
    );
    expect(manualChunksForModule('/repo/frontend/node_modules/scheduler/index.js')).toBe(
      'vendor-react',
    );
  });

  it('keeps router and state packages in the other vendor chunk', () => {
    expect(
      manualChunksForModule('/repo/frontend/node_modules/react-router-dom/dist/index.js'),
    ).toBe('vendor');
    expect(manualChunksForModule('/repo/frontend/node_modules/zustand/esm/index.mjs')).toBe(
      'vendor',
    );
  });

  it('normalizes Windows paths before classifying node_modules packages', () => {
    expect(
      manualChunksForModule('C:\\repo\\frontend\\node_modules\\react-router\\dist\\index.js'),
    ).toBe('vendor');
  });

  it('puts the small packages they bring along into the same chunk', () => {
    expect(manualChunksForModule('/repo/frontend/node_modules/cookie/index.js')).toBe('vendor');
    expect(manualChunksForModule('/repo/frontend/node_modules/@scope/helper/index.js')).toBe(
      'vendor',
    );
  });

  it('classifies pnpm virtual-store package ids by the final node_modules segment', () => {
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/.pnpm/react-dom@18.0.0_react@18.0.0/node_modules/react-dom/index.js',
      ),
    ).toBe('vendor-react');
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/.pnpm/zustand@5.0.13_react@18.0.0/node_modules/zustand/index.js',
      ),
    ).toBe('vendor');
  });
});
