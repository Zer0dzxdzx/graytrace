const NODE_MODULES_MARKER = '/node_modules/';

const REACT_PACKAGES = new Set([
  'react',
  'react-dom',
  'scheduler',
  'use-sync-external-store',
]);

const ROUTER_STATE_PACKAGES = new Set([
  'react-router',
  'react-router-dom',
  'zustand',
]);

const ANTD_SUPPORT_PACKAGES = new Set([
  'antd-style',
  '@ant-design/colors',
  '@ant-design/cssinjs',
  '@ant-design/cssinjs-utils',
  '@ant-design/fast-color',
  '@ant-design/icons',
  '@ant-design/icons-svg',
  '@ant-design/react-slick',
  'dayjs',
]);

const ANTV_LAYOUT_PACKAGES = new Set([
  '@antv/layout',
  'dagre',
  'graphlib',
  'lodash',
  'ml-matrix',
]);

function normalizeModuleId(id: string): string {
  return id.replaceAll('\\', '/');
}

function packagePathFromModuleId(id: string): string | undefined {
  const normalizedId = normalizeModuleId(id);
  const markerIndex = normalizedId.lastIndexOf(NODE_MODULES_MARKER);

  if (markerIndex === -1) {
    return undefined;
  }

  return normalizedId.slice(markerIndex + NODE_MODULES_MARKER.length);
}

function packageNameFromPath(packagePath: string): string {
  const segments = packagePath.split('/');

  if (segments[0]?.startsWith('@')) {
    return `${segments[0]}/${segments[1]}`;
  }

  return segments[0];
}

function isRcPackage(packageName: string): boolean {
  return packageName.startsWith('rc-') || packageName.startsWith('@rc-component/');
}

export function manualChunksForModule(id: string): string | undefined {
  const packagePath = packagePathFromModuleId(id);

  if (!packagePath) {
    return undefined;
  }

  const packageName = packageNameFromPath(packagePath);

  if (REACT_PACKAGES.has(packageName)) {
    return 'vendor-react';
  }

  if (ROUTER_STATE_PACKAGES.has(packageName)) {
    return 'vendor-router-state';
  }

  if (packageName === 'antd') {
    return 'vendor-antd';
  }

  if (ANTD_SUPPORT_PACKAGES.has(packageName) || isRcPackage(packageName)) {
    return 'vendor-antd-support';
  }

  if (packageName === '@antv/g6') {
    return 'vendor-antv-g6';
  }

  if (ANTV_LAYOUT_PACKAGES.has(packageName)) {
    return 'vendor-antv-layout';
  }

  if (packageName === '@antv/component') {
    return 'vendor-antv-component';
  }

  if (packageName.startsWith('@antv/')) {
    return 'vendor-antv-renderer';
  }

  if (packageName === 'html2canvas') {
    return 'vendor-html2canvas';
  }

  return 'vendor-misc';
}
