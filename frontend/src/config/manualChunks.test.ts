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
    expect(
      manualChunksForModule('/repo/frontend/node_modules/react-dom/client.js'),
    ).toBe('vendor-react');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/scheduler/index.js'),
    ).toBe('vendor-react');
  });

  it('keeps Ant Design core and support modules in separate stable chunks', () => {
    expect(
      manualChunksForModule('/repo/frontend/node_modules/antd/es/button/index.js'),
    ).toBe('vendor-antd');
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/@ant-design/icons/es/index.js',
      ),
    ).toBe('vendor-antd-support');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/rc-util/es/ref.js'),
    ).toBe('vendor-antd-support');
  });

  it('keeps tightly-coupled G6 internals together while splitting layout dependencies', () => {
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/@antv/g6/esm/elements/nodes.js',
      ),
    ).toBe('vendor-antv-g6');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/@antv/layout/esm/index.js'),
    ).toBe('vendor-antv-layout');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/dagre/index.js'),
    ).toBe('vendor-antv-layout');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/@antv/component/esm/index.js'),
    ).toBe('vendor-antv-component');
  });

  it('keeps router and state packages in a small shared chunk', () => {
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/react-router-dom/dist/index.js',
      ),
    ).toBe('vendor-router-state');
    expect(
      manualChunksForModule('/repo/frontend/node_modules/zustand/esm/index.mjs'),
    ).toBe('vendor-router-state');
  });

  it('normalizes Windows paths before classifying node_modules packages', () => {
    expect(
      manualChunksForModule(
        'C:\\repo\\frontend\\node_modules\\antd\\es\\table\\index.js',
      ),
    ).toBe('vendor-antd');
  });

  it('groups small uncategorized dependencies into one misc vendor chunk', () => {
    expect(
      manualChunksForModule('/repo/frontend/node_modules/classnames/index.js'),
    ).toBe('vendor-misc');
  });

  it('classifies pnpm virtual-store package ids by the final node_modules segment', () => {
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/.pnpm/antd@5.29.3_react@18.0.0/node_modules/antd/es/card/index.js',
      ),
    ).toBe('vendor-antd');
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/.pnpm/@rc-component+trigger@2.3.1/node_modules/@rc-component/trigger/lib/index.js',
      ),
    ).toBe('vendor-antd-support');
  });

  it('classifies scoped support packages from real dependency names', () => {
    expect(
      manualChunksForModule(
        '/repo/frontend/node_modules/@ant-design/icons-svg/es/asn/AlertOutlined.js',
      ),
    ).toBe('vendor-antd-support');
  });
});
