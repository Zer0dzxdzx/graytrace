export const CONTRACT_VERSION = '0.1.0' as const;

export type SourceType =
  | 'simulated'
  | 'public_sample'
  | 'authorized'
  | 'desensitized'
  | 'demo_fixed';

export type SourcePolicy = 'allowed' | 'needs_redaction' | 'rejected';

export type RedactionStatus = 'not_required' | 'pending' | 'redacted';

export type EntityType =
  | 'account'
  | 'group'
  | 'link'
  | 'platform'
  | 'tool'
  | 'amount'
  | 'slang'
  | 'contact';

export type RelationType =
  | 'lures_to'
  | 'uses_tool'
  | 'on_platform'
  | 'same_operator'
  | 'transacts_via';

export type RiskType =
  | 'fraud_traffic'
  | 'tool_trade'
  | 'account_trade'
  | 'job_scam'
  | 'cheating'
  | 'other';

export type RiskLevel = 'low' | 'medium' | 'high';

export type ClusterType =
  | 'similar_script'
  | 'same_account'
  | 'similar_link'
  | 'suspected_gang';

export type AgentName =
  | 'compliance_clean'
  | 'classify_extract'
  | 'cluster_link'
  | 'report_qa';

export type AgentStatus = 'pending' | 'running' | 'success' | 'failed';

export type EvidenceType = 'source_quote' | 'derived';

export type QualityIssueType =
  | 'no_evidence'
  | 'sensitive_leak'
  | 'over_inference';

export type Severity = 'info' | 'warning' | 'critical';

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'UNAUTHORIZED_SOURCE'
  | 'REDACTION_REQUIRED'
  | 'NOT_FOUND'
  | 'INTERNAL_ERROR';

export interface PageData<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RawIntelImportRequest {
  content: string;
  sourceType: SourceType;
  createdAt: string;
}

export interface RawIntelCreate {
  content: string;
  sourceType: SourceType;
  sourcePolicy: SourcePolicy;
  createdAt: string;
}

export interface RawIntelPublic {
  id: string;
  contentSummaryMasked: string;
  sourceType: SourceType;
  sourcePolicy: SourcePolicy;
  createdAt: string;
}

export interface CleanIntel {
  id: string;
  rawIntelId: string;
  cleanTextMasked: string;
  redactionStatus: RedactionStatus;
  piiFlags: string[];
}

export interface EvidenceItem {
  id: string;
  sourceIntelId: string;
  quoteMasked: string;
  evidenceType: EvidenceType;
  createdAt: string;
}

export interface Entity {
  id: string;
  type: EntityType;
  valueMasked: string;
  confidence: number;
  evidenceIds: string[];
}

export interface Relation {
  id: string;
  sourceEntityId: string;
  targetEntityId: string;
  relationType: RelationType;
  confidence: number;
  evidenceIds: string[];
}

export interface RiskFinding {
  id: string;
  riskType: RiskType;
  riskLevel: RiskLevel;
  confidence: number;
  evidenceIds: string[];
}

export interface IntelCluster {
  id: string;
  clusterType: ClusterType;
  memberIds: string[];
  summary: string;
  confidence: number;
}

export interface AgentStep {
  id: string;
  agentName: AgentName;
  status: AgentStatus;
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
  createdAt: string;
}

export interface QualityIssue {
  id: string;
  type: QualityIssueType;
  severity: Severity;
  message: string;
  evidenceIds: string[];
  sectionId?: string | null;
  evidenceId?: string | null;
}

export interface ReportSection {
  heading: string;
  /** Plain text only. Do not render with dangerouslySetInnerHTML. */
  body: string;
  evidenceIds: string[];
}

export interface Report {
  id: string;
  title: string;
  sections: ReportSection[];
  evidenceIds: string[];
  qualityIssues: QualityIssue[];
  createdAt: string;
}

export interface ErrorDetail {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown> | null;
}

export interface OkResponse<T> {
  ok: true;
  data: T;
  error: null;
}

export interface ErrResponse {
  ok: false;
  data: null;
  error: ErrorDetail;
}

export type ApiResponse<T> = OkResponse<T> | ErrResponse;

export interface AnalysisData {
  rawIntel: RawIntelPublic[];
  cleanIntel: CleanIntel[];
  entities: Entity[];
  relations: Relation[];
  riskFindings: RiskFinding[];
  clusters: IntelCluster[];
  agentSteps: AgentStep[];
  evidenceItems: EvidenceItem[];
  report: Report;
}

export type AnalysisResponse = ApiResponse<AnalysisData>;
