import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { EvidenceItem, QualityIssue } from '../../../../contracts/generated/types';
import type { AnalysisRunResult } from '../../api/analyze';
import Fold from '../../components/Fold';
import { Confidence, QcMark, RelationSwatch, RiskLevelTag } from '../../components/Marks';
import { markText, quotesFor, sourceNumber } from '../../components/SourceStrip/quotes';
import { relationMeta } from '../../constants/colors';
import { entityName, entityTypeLabel, isBlankValue } from '../../constants/entities';
import { keepAmounts } from '../../utils/amounts';
import type { ReportChapter } from '../../utils/report';
import { evidenceTypeLabel, excerptEdges, qualityIssueLabel } from './reportDisplay';
import SourceRefs from './SourceRefs';
import type { Picked, PickOwner } from './picked';

/** 这一章引用的证据逐条列出，再列出这些实体之间的关系。 */
function EvidenceDetails({ data, evidence }: { data: AnalysisRunResult; evidence: EvidenceItem[] }) {
  const evidenceIds = new Set(evidence.map((item) => item.id));
  const entities = data.entities.filter((entity) => entity.evidenceIds.some((id) => evidenceIds.has(id)));
  const entityById = new Map(entities.map((entity) => [entity.id, entity]));
  const relations = data.relations.filter((relation) => entityById.has(relation.sourceEntityId) && entityById.has(relation.targetEntityId));

  return (
    <>
      <table className="wb-table report-evidence">
        <thead>
          <tr>
            <th>证据摘录</th>
            <th className="wb-only-wide">涉及的实体</th>
            <th className="wb-only-wide">类型</th>
            <th>来源</th>
          </tr>
        </thead>
        <tbody>
          {evidence.map((item) => {
            const linked = entities.filter((entity) => entity.evidenceIds.includes(item.id));
            const names = linked.map((entity) => `${entityTypeLabel(entity.type)}：${entity.valueMasked}`).join('，') || '没有实体';
            const number = sourceNumber(data, item.sourceIntelId);
            const [before, after] = excerptEdges(data, item);
            return (
              <tr key={item.id}>
                <td>
                  {before}
                  {markText(item.quoteMasked, linked.map((entity) => entity.valueMasked)).map((piece, i) => (
                    piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text
                  ))}
                  {after}
                  <small className="wb-only-phone">{names}</small>
                </td>
                <td className="wb-only-wide">{names}</td>
                <td className="wb-only-wide">{evidenceTypeLabel(item.evidenceType)}</td>
                <td>{number ? `材料 ${number}` : item.sourceIntelId}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {relations.length > 0 ? (
        <>
          <h4>实体关系</h4>
          <ul className="report-relations">
            {relations.map((relation) => {
              const end = (id: string) => {
                const entity = entityById.get(id)!;
                return <><b>{entityName(entity)}</b>{isBlankValue(entity.valueMasked) ? null : <small>{` ${entityTypeLabel(entity.type)}`}</small>}</>;
              };
              return (
                <li key={relation.id}>
                  <span className="report-relations__line" aria-hidden="true">
                    <i className="wb-ring" />
                    <RelationSwatch type={relation.relationType} width={60} />
                    <i className="wb-ring" />
                  </span>
                  <span>
                    {end(relation.sourceEntityId)}
                    {` ${relationMeta(relation.relationType).label} `}
                    {end(relation.targetEntityId)}
                  </span>
                  <b><Confidence value={relation.confidence} /></b>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      {relations.length === 0 && entities.length > 1 ? (
        <p className="wb-note">以上实体由共享证据关联，未检测到直接关系边。</p>
      ) : null}
    </>
  );
}

interface ChapterProps {
  chapter: ReportChapter;
  /** 这一章的结论复核过：已通过、已驳回 */
  verdict?: string;
  issues: QualityIssue[];
  data: AnalysisRunResult;
  picked: Picked | null;
  onPick: (owner: PickOwner, source: string) => void;
  onDashboard: boolean;
}

/** 报告的一章：标题、正文，右边一段线接到它的出处。质检没通过的画灰色虚线和叉。 */
function Chapter({ chapter, verdict, issues, data, picked, onPick, onDashboard }: ChapterProps) {
  const [expanded, setExpanded] = useState(false);
  const { id, section, label, title, heading, finding } = chapter;
  const citedIds = section.evidenceIds ?? [];
  const cited = new Set(citedIds);
  const evidence = data.evidenceItems.filter((item) => cited.has(item.id));
  const missing = cited.size - evidence.length;
  // 提示级别的不算没通过
  const failed = issues.some((issue) => issue.severity !== 'info');

  return (
    <article id={id} className="report-chapter">
      <div className="report-chapter__head">
        {/* 编号和标题分开排，中间留空，不用「·」 */}
        <h3 tabIndex={-1} aria-label={`报告章节标题：${heading}`}>
          <span>{label}</span>
          {title}
        </h3>
        {finding ? <p><RiskLevelTag level={finding.riskLevel} /> <Confidence value={finding.confidence} />{verdict ? <span className="wb-tag">{verdict}</span> : null}</p> : null}
      </div>

      <div className="report-chapter__text">
        {issues.length > 0 ? (
          <ul className="report-issues">
            {issues.map((issue) => (
              <li key={issue.id}>
                {issue.severity === 'info' ? null : <QcMark passed={false} />}
                <p>
                  <strong>{qualityIssueLabel(issue.type)}</strong> {issue.message}
                  {issue.type === 'no_evidence' ? (
                    <small>本章节存在无证据支撑的论断，以下内容可能缺乏相应证据链支持</small>
                  ) : null}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="report-chapter__body">{keepAmounts(section.body)}</p>
      </div>

      <div className="report-chapter__source">
        <div className="report-chapter__line">
          {evidence.length > 0 && !failed ? <QcMark passed /> : null}
          {evidence.length > 0 ? (
            <SourceRefs
              owner={{ from: id, evidenceIds: citedIds, why: <><b>{label}</b> {title}</> }}
              quotes={quotesFor(data, citedIds)}
              picked={picked}
              onPick={onPick}
            />
          ) : null}
          <span>{`证据 ${evidence.length} 条`}</span>
          {missing > 0 ? <strong>{`缺失证据 ${missing} 条`}</strong> : null}
        </div>
        {citedIds.length > 0 ? (
          <p className="report-chapter__links">
            <button type="button" className="wb-link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? '收起证据详情' : '展开证据详情'}
            </button>
            {onDashboard ? <Link className="wb-link" to={`/dashboard#${id}`}>在图谱中查看</Link> : null}
          </p>
        ) : null}
      </div>

      <Fold open={expanded} className="report-chapter__details">
        <EvidenceDetails data={data} evidence={evidence} />
      </Fold>
    </article>
  );
}

export default Chapter;
