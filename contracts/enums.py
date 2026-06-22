from __future__ import annotations

from enum import StrEnum


class SourceType(StrEnum):
    """情报来源类型。"""

    SIMULATED = "simulated"
    PUBLIC_SAMPLE = "public_sample"
    AUTHORIZED = "authorized"
    DESENSITIZED = "desensitized"
    DEMO_FIXED = "demo_fixed"


class SourcePolicy(StrEnum):
    """来源合规判定结果。"""

    ALLOWED = "allowed"
    NEEDS_REDACTION = "needs_redaction"
    REJECTED = "rejected"


class RedactionStatus(StrEnum):
    """脱敏状态。"""

    NOT_REQUIRED = "not_required"
    PENDING = "pending"
    REDACTED = "redacted"


class EntityType(StrEnum):
    """诈骗引流研判首版实体类型。"""

    ACCOUNT = "account"
    GROUP = "group"
    LINK = "link"
    PLATFORM = "platform"
    TOOL = "tool"
    AMOUNT = "amount"
    SLANG = "slang"
    CONTACT = "contact"


class RelationType(StrEnum):
    """实体关系类型。"""

    LURES_TO = "lures_to"
    USES_TOOL = "uses_tool"
    ON_PLATFORM = "on_platform"
    SAME_OPERATOR = "same_operator"
    TRANSACTS_VIA = "transacts_via"


class RiskType(StrEnum):
    """首版风险类型 — Day 10 扩展为 5 类。

    account_trade 覆盖账号买卖与账号运营链 / 跨情报复用账号资产。
    """

    FRAUD_TRAFFIC = "fraud_traffic"
    TOOL_TRADE = "tool_trade"
    ACCOUNT_TRADE = "account_trade"
    JOB_SCAM = "job_scam"
    CHEATING = "cheating"
    OTHER = "other"


class RiskLevel(StrEnum):
    """风险等级。"""

    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class ClusterType(StrEnum):
    """聚类类型。"""

    SIMILAR_SCRIPT = "similar_script"
    SAME_ACCOUNT = "same_account"
    SIMILAR_LINK = "similar_link"
    SUSPECTED_GANG = "suspected_gang"


class AgentName(StrEnum):
    """首版核心 Agent 名称。"""

    COMPLIANCE_CLEAN = "compliance_clean"
    CLASSIFY_EXTRACT = "classify_extract"
    CLUSTER_LINK = "cluster_link"
    REPORT_QA = "report_qa"


class AgentStatus(StrEnum):
    """Agent 执行状态。"""

    PENDING = "pending"
    RUNNING = "running"
    SUCCESS = "success"
    FAILED = "failed"


class EvidenceType(StrEnum):
    """证据类型。"""

    SOURCE_QUOTE = "source_quote"
    DERIVED = "derived"


class QualityIssueType(StrEnum):
    """报告质检问题类型。"""

    NO_EVIDENCE = "no_evidence"
    SENSITIVE_LEAK = "sensitive_leak"
    OVER_INFERENCE = "over_inference"


class Severity(StrEnum):
    """质检问题严重程度。"""

    INFO = "info"
    WARNING = "warning"
    CRITICAL = "critical"
