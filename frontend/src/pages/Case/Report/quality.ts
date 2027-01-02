import type { QualityIssue } from '../../../../../contracts/generated/types';
import { TOP, type Place } from './chapters';

export interface ReportIssue extends Place {
  id: string;
  text: string;
  /** 只是提示，不算没通过 */
  isHint: boolean;
}

/** 后端的每一句都以「章节「风险摘要」里的」开头，而问题就写在那一条下面，不用再说一遍 */
const textOf = ({ message }: QualityIssue) =>
  message.replace(/^章节「[^」]*」(里的)?/, '').replace(/脱敏/g, '打码');

/** 质检的结论，一句话。页面上那几处还能点，所以「在哪」另外写。 */
export function qualityWords(
  failed: ReportIssue[],
  outside: number,
): { result: string; outside: string | null } {
  if (failed.length > 0)
    return {
      result: `${failed.length} 处要看`,
      outside: outside > 0 ? `没写进报告的部分还有 ${outside} 处。` : null,
    };
  return outside > 0
    ? { result: '写进报告的没发现问题', outside: `没写进报告的部分有 ${outside} 处。` }
    : { result: '没发现问题', outside: null };
}

/** 质检问题各在报告的什么地方。有的章没写进报告，那些章里的问题只数个数。 */
export function placeIssues(
  issues: QualityIssue[],
  placeOf: (sectionId: string) => Place | undefined,
): { issues: ReportIssue[]; outside: number } {
  const placed = issues.map((issue) => ({
    id: issue.id,
    text: textOf(issue),
    isHint: issue.severity === 'info',
    place: issue.sectionId ? placeOf(issue.sectionId) : TOP,
  }));
  return {
    issues: placed.flatMap(({ place, ...issue }) => (place ? [{ ...issue, ...place }] : [])),
    outside: placed.filter(({ place, isHint }) => !place && !isHint).length,
  };
}
