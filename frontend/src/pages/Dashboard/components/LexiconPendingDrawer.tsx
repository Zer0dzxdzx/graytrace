import { useEffect, useState } from 'react';
import { Alert, Button, Drawer, Input, Spin, Tag, Typography } from 'antd';
import type { LexiconReviewResult, MainTerm, PendingCandidate } from '../../../api/lexicon';
import {
  acceptLexiconCandidate,
  getLexiconMainTerms,
  getLexiconPending,
  mergeLexiconCandidate,
  rejectLexiconCandidate,
} from '../../../api/lexicon';

const { Text, Paragraph } = Typography;

interface LexiconPendingDrawerProps {
  open: boolean;
  onClose: () => void;
  onReviewed?: () => void;
}

export default function LexiconPendingDrawer({
  open,
  onClose,
  onReviewed,
}: LexiconPendingDrawerProps) {
  const [candidates, setCandidates] = useState<PendingCandidate[]>([]);
  const [mainTerms, setMainTerms] = useState<MainTerm[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [refreshWarning, setRefreshWarning] = useState<string | null>(null);
  const [mainTermsError, setMainTermsError] = useState<string | null>(null);
  const [reviewingSlang, setReviewingSlang] = useState<string | null>(null);
  const [acceptOpenSlang, setAcceptOpenSlang] = useState<string | null>(null);
  const [mergeOpenSlang, setMergeOpenSlang] = useState<string | null>(null);
  const [rejectOpenSlang, setRejectOpenSlang] = useState<string | null>(null);
  const [mergeTargets, setMergeTargets] = useState<Record<string, string>>({});
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [reviewToken, setReviewToken] = useState('');

  const loadQueue = () => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setActionError(null);
    setSuccessMessage(null);
    setRefreshWarning(null);
    setMainTermsError(null);
    getLexiconPending()
      .then(async (pending) => {
        if (!cancelled) {
          setCandidates(pending);
        }
        try {
          const terms = await getLexiconMainTerms();
          if (!cancelled) {
            setMainTerms(terms);
          }
        } catch (err: unknown) {
          if (!cancelled) {
            setMainTerms([]);
            setMainTermsError(
              err instanceof Error ? err.message : '主词库合并目标加载失败',
            );
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCandidates([]);
          setError(err instanceof Error ? err.message : '候选区加载失败');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  };

  useEffect(() => {
    if (!open) return;
    return loadQueue();
  }, [open]);

  const refreshAfterReview = async () => {
    const pending = await getLexiconPending();
    setCandidates(pending);
    try {
      const terms = await getLexiconMainTerms();
      setMainTerms(terms);
      setMainTermsError(null);
    } catch (err: unknown) {
      setMainTerms([]);
      setMainTermsError(
        err instanceof Error ? err.message : '主词库合并目标加载失败',
      );
    }
  };

  const runReviewAction = async (
    slang: string,
    action: () => Promise<LexiconReviewResult>,
    formatSuccessMessage: (result: LexiconReviewResult) => string,
  ) => {
    setReviewingSlang(slang);
    setActionError(null);
    setSuccessMessage(null);
    setRefreshWarning(null);
    try {
      const result = await action();
      setCandidates((current) => current.filter((item) => item.slang !== slang));
      setAcceptOpenSlang(null);
      setMergeOpenSlang(null);
      setRejectOpenSlang(null);
      setSuccessMessage(formatSuccessMessage(result));
      onReviewed?.();
      try {
        await refreshAfterReview();
      } catch (err: unknown) {
        setRefreshWarning(
          `审核已写入，但刷新候选区失败：${
            err instanceof Error ? err.message : '候选区刷新失败'
          }`,
        );
      }
    } catch (err: unknown) {
      setActionError(err instanceof Error ? err.message : '审核操作失败');
    } finally {
      setReviewingSlang(null);
    }
  };

  const currentReviewToken = () => {
    const token = reviewToken.trim();
    return token || undefined;
  };

  const acceptWithReviewToken = (slang: string) => {
    const token = currentReviewToken();
    return token
      ? acceptLexiconCandidate(slang, token)
      : acceptLexiconCandidate(slang);
  };

  const mergeWithReviewToken = (slang: string, targetWord: string) => {
    const token = currentReviewToken();
    return token
      ? mergeLexiconCandidate(slang, targetWord, token)
      : mergeLexiconCandidate(slang, targetWord);
  };

  const rejectWithReviewToken = (slang: string, reason: string) => {
    const token = currentReviewToken();
    return token
      ? rejectLexiconCandidate(slang, reason, token)
      : rejectLexiconCandidate(slang, reason);
  };

  return (
    <Drawer title="黑话词库审核" open={open} onClose={onClose} width={520}>
      <section style={introStyle}>
        <Text strong style={{ fontSize: 15 }}>
          这是词库审核，不是案件风险复核。
        </Text>
        <Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 0 }}>
          Agent 在分析中发现疑似新黑话；人工确认后才写入主词库，用于后续黑话命中和风险识别。
        </Paragraph>
        <div style={introTagsStyle}>
          <Tag color="processing" style={{ marginInlineEnd: 0 }}>人工审核后入库</Tag>
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>影响后续识别</Tag>
        </div>
      </section>

      <div style={guideStyle}>
        <Text style={guideItemStyle}>通过：确认是新黑话，加入主词库</Text>
        <Text style={guideItemStyle}>合并：作为已有主词的别名或变体</Text>
        <Text style={guideItemStyle}>驳回：误报、泛词或不收录</Text>
      </div>

      {loading && (
        <div style={{ textAlign: 'center', padding: '40px 0' }}>
          <Spin />
        </div>
      )}

      {!loading && error && (
        <Alert
          type="warning"
          showIcon
          message="候选区加载失败"
          description={error}
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && actionError && (
        <Alert
          type="error"
          showIcon
          message="审核操作失败"
          description={actionError}
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && successMessage && (
        <Alert
          type="success"
          showIcon
          message="审核已完成"
          description={successMessage}
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && refreshWarning && (
        <Alert
          type="warning"
          showIcon
          message="候选区刷新失败"
          description={refreshWarning}
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && !error && mainTermsError && (
        <Alert
          type="warning"
          showIcon
          message="合并目标加载失败"
          description={`${mainTermsError}；通过和驳回仍可继续。`}
          style={{ marginBottom: 16 }}
        />
      )}

      {!loading && !error && (
        <div style={reviewTokenStyle}>
          <label style={labelStyle}>
            <span>服务器审核 Token（可选）</span>
            <Input.Password
              aria-label="服务器审核 Token（可选）"
              value={reviewToken}
              placeholder="服务器设置 LEXICON_REVIEW_TOKEN 时填写"
              autoComplete="off"
              onChange={(event) => setReviewToken(event.target.value)}
            />
          </label>
          <Text type="secondary" style={{ fontSize: 12 }}>
            本地演示可留空；部署环境开启服务端审核 Token 后再填写。
          </Text>
        </div>
      )}

      {!loading && !error && (
        <div style={commandStyle}>
          <Text strong>命令行备用入口</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            页面不可用时再使用；正常审核直接在这里点通过、合并或驳回。
          </Text>
          <code style={codeStyle}>uv run python scripts/review-lexicon.py</code>
        </div>
      )}

      {!loading && !error && candidates.length === 0 && (
        <Text type="secondary">暂无待审候选词，请运行分析后查看</Text>
      )}

      {!loading && !error &&
        candidates.map((c) => {
          const isReviewing = reviewingSlang !== null;
          return (
          <div
            key={c.slang}
            style={{
              border: '1px solid #f0f0f0',
              borderRadius: 8,
              borderLeft: '3px solid #1677ff',
              padding: '12px 16px',
              marginBottom: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <Text strong style={{ fontSize: 16 }}>
                "{c.slang}"
              </Text>
              <Tag color="blue">出现 {c.frequency} 次</Tag>
            </div>

            <Paragraph style={{ fontSize: 13, color: '#666', marginBottom: 4 }}>
              来源：{c.sourceIntels.join(' · ')}
            </Paragraph>
            <Paragraph style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>
              最近出现：{c.lastSeen}
            </Paragraph>

            {c.contexts.length > 0 && (
              <div style={{ fontSize: 13, color: '#999' }}>
                例句：
                {c.contexts.map((ctx, i) => (
                  <div key={i} style={{ paddingLeft: 8, lineHeight: 1.6 }}>
                    ...{ctx}...
                  </div>
                ))}
              </div>
            )}

            <div style={actionsStyle}>
              <Button
                size="small"
                type="primary"
                aria-label={`通过 ${c.slang}`}
                disabled={isReviewing}
                onClick={() => {
                  setAcceptOpenSlang(acceptOpenSlang === c.slang ? null : c.slang);
                  setMergeOpenSlang(null);
                  setRejectOpenSlang(null);
                }}
              >
                通过
              </Button>
              <Button
                size="small"
                aria-label={`合并 ${c.slang}`}
                disabled={isReviewing}
                onClick={() => {
                  setMergeOpenSlang(mergeOpenSlang === c.slang ? null : c.slang);
                  setAcceptOpenSlang(null);
                  setRejectOpenSlang(null);
                }}
              >
                合并
              </Button>
              <Button
                size="small"
                danger
                aria-label={`驳回 ${c.slang}`}
                disabled={isReviewing}
                onClick={() => {
                  setRejectOpenSlang(rejectOpenSlang === c.slang ? null : c.slang);
                  setAcceptOpenSlang(null);
                  setMergeOpenSlang(null);
                }}
              >
                驳回
              </Button>
            </div>

            {acceptOpenSlang === c.slang && (
              <div style={inlinePanelStyle}>
                <Text type="secondary" style={{ fontSize: 13 }}>
                  确认通过后会把该候选词写入主词库。
                </Text>
                <Button
                  size="small"
                  type="primary"
                  aria-label={`确认通过 ${c.slang}`}
                  loading={reviewingSlang === c.slang}
                  disabled={isReviewing && reviewingSlang !== c.slang}
                  onClick={() => {
                    void runReviewAction(
                      c.slang,
                      () => acceptWithReviewToken(c.slang),
                      (result) => `已通过「${result.slang}」，已写入主词库 ${result.lexiconVersion}。`,
                    );
                  }}
                >
                  确认通过
                </Button>
              </div>
            )}

            {mergeOpenSlang === c.slang && (
              <div style={inlinePanelStyle}>
                <label style={labelStyle}>
                  <span>合并到主词</span>
                  <select
                    aria-label={`选择合并目标 ${c.slang}`}
                    value={mergeTargets[c.slang] ?? ''}
                    disabled={isReviewing || mainTerms.length === 0}
                    onChange={(event) => {
                      setMergeTargets({ ...mergeTargets, [c.slang]: event.target.value });
                    }}
                    style={selectStyle}
                  >
                    <option value="">选择已有主词</option>
                    {mainTerms.map((term) => (
                      <option key={term.word} value={term.word}>
                        {formatMainTermOption(term)}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  size="small"
                  type="primary"
                  aria-label={`确认合并 ${c.slang}`}
                  disabled={isReviewing || !mergeTargets[c.slang]}
                  loading={reviewingSlang === c.slang}
                  onClick={() => {
                    const target = mergeTargets[c.slang];
                    if (!target) return;
                    void runReviewAction(
                      c.slang,
                      () => mergeWithReviewToken(c.slang, target),
                      (result) => `已合并「${result.slang}」到「${result.targetWord ?? target}」，当前版本 ${result.lexiconVersion}。`,
                    );
                  }}
                >
                  确认合并
                </Button>
              </div>
            )}

            {rejectOpenSlang === c.slang && (
              <div style={inlinePanelStyle}>
                <label style={labelStyle}>
                  <span>驳回原因（可选）</span>
                  <Input.TextArea
                    aria-label={`驳回原因 ${c.slang}`}
                    value={rejectReasons[c.slang] ?? ''}
                    rows={2}
                    placeholder="可选：填写误报、泛词、已有同义词等原因"
                    disabled={isReviewing}
                    onChange={(event) => {
                      setRejectReasons({ ...rejectReasons, [c.slang]: event.target.value });
                    }}
                  />
                </label>
                <Button
                  size="small"
                  danger
                  aria-label={`确认驳回 ${c.slang}`}
                  loading={reviewingSlang === c.slang}
                  disabled={isReviewing && reviewingSlang !== c.slang}
                  onClick={() => {
                    const reason = rejectReasons[c.slang]?.trim() ?? '';
                    void runReviewAction(
                      c.slang,
                      () => rejectWithReviewToken(c.slang, reason),
                      (result) => reason
                        ? `已驳回「${result.slang}」，原因：${reason}。`
                        : `已驳回「${result.slang}」，未填写原因。`,
                    );
                  }}
                >
                  确认驳回
                </Button>
              </div>
            )}
          </div>
          );
        })}
    </Drawer>
  );
}

function formatMainTermOption(term: MainTerm): string {
  if (term.aliases.length === 0) {
    return term.word;
  }
  return `${term.word}（${term.aliases.join('、')}）`;
}

const commandStyle: React.CSSProperties = {
  border: '1px solid #f0f0f0',
  borderRadius: 8,
  background: '#fafafa',
  padding: '10px 12px',
  marginBottom: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const introStyle: React.CSSProperties = {
  border: '1px solid #d6e4ff',
  borderRadius: 8,
  background: '#f8fbff',
  padding: '12px 14px',
  marginBottom: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const introTagsStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 6,
};

const guideStyle: React.CSSProperties = {
  display: 'grid',
  gap: 8,
  marginBottom: 16,
};

const guideItemStyle: React.CSSProperties = {
  display: 'block',
  border: '1px solid #f0f0f0',
  borderRadius: 8,
  background: '#fff',
  padding: '8px 10px',
  fontSize: 13,
};

const reviewTokenStyle: React.CSSProperties = {
  border: '1px solid #f0f0f0',
  borderRadius: 8,
  background: '#fff',
  padding: '10px 12px',
  marginBottom: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const codeStyle: React.CSSProperties = {
  display: 'block',
  color: '#be123c',
  background: '#fff',
  border: '1px solid #f0f0f0',
  borderRadius: 6,
  padding: '6px 8px',
  whiteSpace: 'normal',
  wordBreak: 'break-all',
};

const actionsStyle: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  marginTop: 12,
  flexWrap: 'wrap',
};

const inlinePanelStyle: React.CSSProperties = {
  marginTop: 10,
  padding: 10,
  border: '1px solid #f0f0f0',
  borderRadius: 8,
  background: '#fff',
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 13,
  color: '#666',
};

const selectStyle: React.CSSProperties = {
  minHeight: 32,
  borderRadius: 6,
  border: '1px solid #d9d9d9',
  padding: '4px 8px',
};
