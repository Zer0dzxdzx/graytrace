import type { EvidenceItem, Report, ReportSection } from '../../../../contracts/generated/types';

export interface EvidenceMetrics {
  uniqueEvidenceCount: number;
  evidenceReferenceCount: number;
}

export function buildEvidenceMetrics(report: Pick<Report, 'sections' | 'evidenceIds'>, evidenceItems: EvidenceItem[]): EvidenceMetrics {
  const availableEvidenceIds = new Set(evidenceItems.map((item) => item.id));
  const reportEvidenceIds = new Set<string>();
  for (const evidenceId of report.evidenceIds ?? []) {
    reportEvidenceIds.add(evidenceId);
  }
  for (const section of report.sections) {
    for (const evidenceId of section.evidenceIds ?? []) {
      reportEvidenceIds.add(evidenceId);
    }
  }
  return {
    uniqueEvidenceCount: Array.from(reportEvidenceIds).filter((id) => availableEvidenceIds.has(id)).length,
    evidenceReferenceCount: report.sections.reduce(
      (sum, section) => sum + (section.evidenceIds?.length ?? 0),
      0,
    ),
  };
}

export function formatReportSectionHeading(section: ReportSection, index: number): string {
  if (/^章节\s*\d{1,3}\s*·\s*/.test(section.heading)) {
    return section.heading;
  }
  const ordinal = String(index + 1).padStart(2, '0');
  return `章节 ${ordinal} · ${section.heading}`;
}
