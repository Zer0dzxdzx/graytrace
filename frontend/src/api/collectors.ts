import type { RawIntelImportRequest } from '../../../contracts/generated/types';
import { request } from './request';

export interface CollectorSource {
  key: string;
  label: string;
  category: string;
  module: string;
  complianceNote: string;
  inputHint: string;
}

export interface CollectorSources {
  authorized: CollectorSource[];
  publicOsint: CollectorSource[];
}

/** 一天采集一批 */
export interface CollectorRun {
  /** 2026-06-07 */
  date: string;
  itemCount: number;
  /** 没采到、用备用样本顶上的条数 */
  fallbackCount: number;
  /** 来源 → 采集脚本写的状态，见 scripts/collect.py */
  sources: Record<string, string>;
  durationMs?: number | null;
  generatedAt?: string | null;
}

export interface CollectorItem extends RawIntelImportRequest {
  id: string;
  collection: {
    sourcePlatform: string;
    sourceUrlMasked: string;
    collectedAt: string;
    collectorMethod: string;
    complianceRef: string;
    licenseNote: string;
  };
}

export function getCollectorSources(): Promise<CollectorSources> {
  return request('采集来源', '/api/collectors/sources');
}

export async function listCollectorRuns(): Promise<CollectorRun[]> {
  const { runs } = await request<{ runs: CollectorRun[] }>('采集批次', '/api/collectors/runs');
  return runs;
}

export async function getCollectorItems(date: string): Promise<CollectorItem[]> {
  const { items } = await request<{ items: CollectorItem[] }>(
    '采集批次',
    `/api/collectors/runs/${date}`,
  );
  return items;
}
