import { useEffect, useState } from 'react';
import { Drawer, Input } from 'antd';
import type { LexiconReviewResult, MainTerm, PendingCandidate } from '../../../api/lexicon';
import {
  acceptLexiconCandidate,
  getLexiconMainTerms,
  getLexiconPending,
  mergeLexiconCandidate,
  rejectLexiconCandidate,
} from '../../../api/lexicon';
import Fold from '../../../components/Fold';
import { messageOf } from '../../../utils/errors';
import { formatTime } from '../../../utils/time';

interface LexiconPendingDrawerProps {
  open: boolean;
  onClose: () => void;
  onReviewed?: () => void;
}

type ReviewAction = 'accept' | 'merge' | 'reject';

const ACTIONS: Array<{ action: ReviewAction; label: string; meaning: string }> = [
  { action: 'accept', label: '通过', meaning: '确认是新黑话，加入主词库' },
  { action: 'merge', label: '合并', meaning: '作为已有主词的别名或变体' },
  { action: 'reject', label: '驳回', meaning: '误报、泛词或不收录' },
];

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
  /** 哪个词的哪个操作正展开着，同一时间只有一个 */
  const [panel, setPanel] = useState<{ slang: string; action: ReviewAction } | null>(null);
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
              messageOf(err, '主词库合并目标加载失败'),
            );
          }
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setCandidates([]);
          setError(messageOf(err, '候选区加载失败'));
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
        messageOf(err, '主词库合并目标加载失败'),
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
      setPanel(null);
      setSuccessMessage(formatSuccessMessage(result));
      onReviewed?.();
      try {
        await refreshAfterReview();
      } catch (err: unknown) {
        setRefreshWarning(
          `审核已写入，但刷新候选区失败：${
            messageOf(err, '候选区刷新失败')
          }`,
        );
      }
    } catch (err: unknown) {
      setActionError(messageOf(err, '审核操作失败'));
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

  const isReviewing = reviewingSlang !== null;

  function confirmPanel(slang: string, action: ReviewAction) {
    if (action === 'accept') {
      return runReviewAction(
        slang,
        () => acceptWithReviewToken(slang),
        (result) => `已通过「${result.slang}」，已写入主词库 ${result.lexiconVersion}。`,
      );
    }
    if (action === 'merge') {
      const target = mergeTargets[slang];
      return runReviewAction(
        slang,
        () => mergeWithReviewToken(slang, target),
        (result) => `已合并「${result.slang}」到「${result.targetWord ?? target}」，当前版本 ${result.lexiconVersion}。`,
      );
    }
    const reason = rejectReasons[slang]?.trim() ?? '';
    return runReviewAction(
      slang,
      () => rejectWithReviewToken(slang, reason),
      (result) => (reason ? `已驳回「${result.slang}」，原因：${reason}。` : `已驳回「${result.slang}」，未填写原因。`),
    );
  }

  const notices = [
    { title: '候选区加载失败', text: error, tone: 'red' },
    { title: '审核操作失败', text: actionError, tone: 'red' },
    { title: '审核已完成', text: successMessage, tone: '' },
    { title: '候选区刷新失败', text: refreshWarning, tone: 'red' },
    { title: '合并目标加载失败', text: !error && mainTermsError ? `${mainTermsError}；通过和驳回仍可继续。` : null, tone: 'red' },
  ];

  return (
    <Drawer title="黑话词库审核" open={open} onClose={onClose} width={520} rootClassName="lexicon">
      <p><strong>这是词库审核，不是案件风险复核。</strong></p>
      <p>分析时会找出疑似新黑话；人工确认后才写入主词库，用于后续黑话命中和风险识别。</p>
      <div className="lexicon-word">
        <span className="wb-tag">人工审核后入库</span>
        <span className="wb-tag">影响后续识别</span>
      </div>
      <ul className="lexicon-guide">
        {ACTIONS.map(({ action, label, meaning }) => <li key={action}>{`${label}：${meaning}`}</li>)}
      </ul>

      {loading ? <p className="wb-note" role="status">正在读取候选区…</p> : notices.map(({ title, text, tone }) => (text ? (
        <div key={title} className={`wb-alert${tone ? ` wb-alert--${tone}` : ''}`} role={tone ? 'alert' : 'status'}>
          <strong>{title}</strong>
          <p>{text}</p>
        </div>
      ) : null))}

      {!loading && !error && candidates.length === 0 ? <p className="lexicon-empty">暂无待审候选词。新词要靠大模型联网分析才能发现，离线时不会增加。</p> : null}

      {!loading && !error ? (
        <ul className="lexicon-list">
          {candidates.map(({ slang, frequency, sourceIntels, lastSeen, contexts }) => {
            const opened = panel?.slang === slang ? panel.action : null;
            const confirmLabel = ACTIONS.find(({ action }) => action === opened)?.label;
            return (
              <li key={slang}>
                <div className="lexicon-word">
                  <h3>"{slang}"</h3>
                  <span className="wb-tag">{`出现 ${frequency} 次`}</span>
                </div>
                <p className="wb-note">{`来源：${sourceIntels.join(' · ')}`}</p>
                <p className="wb-note">{`最近出现：${formatTime(lastSeen)}`}</p>
                {contexts.length > 0 ? (
                  <ul className="lexicon-contexts" aria-label="例句">
                    {/* 有的例句自己带着省略号，先去掉再统一加 */}
                    {contexts.map((context, i) => <li key={i}>…{context.replace(/^[.…]+|[.…]+$/g, '')}…</li>)}
                  </ul>
                ) : null}

                <div className="wb-seg" role="group" aria-label={`审核 ${slang}`}>
                  {ACTIONS.map(({ action, label }) => (
                    <button
                      key={action}
                      type="button"
                      aria-label={`${label} ${slang}`}
                      aria-pressed={opened === action}
                      disabled={isReviewing}
                      onClick={() => setPanel(opened === action ? null : { slang, action })}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <Fold open={opened !== null} className="lexicon-panel">
                  {opened === 'accept' ? <p>确认通过后会把该候选词写入主词库。</p> : null}
                  {opened === 'merge' ? (
                    <label className="wb-field">
                      <span className="wb-field__label">合并到主词</span>
                      <select
                        aria-label={`选择合并目标 ${slang}`}
                        value={mergeTargets[slang] ?? ''}
                        disabled={isReviewing || mainTerms.length === 0}
                        onChange={(event) => setMergeTargets({ ...mergeTargets, [slang]: event.target.value })}
                      >
                        <option value="">选择已有主词</option>
                        {mainTerms.map((term) => <option key={term.word} value={term.word}>{formatMainTermOption(term)}</option>)}
                      </select>
                    </label>
                  ) : null}
                  {opened === 'reject' ? (
                    <label className="wb-field">
                      <span className="wb-field__label">驳回原因（可选）</span>
                      <Input.TextArea
                        aria-label={`驳回原因 ${slang}`}
                        value={rejectReasons[slang] ?? ''}
                        rows={2}
                        placeholder="可选：填写误报、泛词、已有同义词等原因"
                        disabled={isReviewing}
                        onChange={(event) => setRejectReasons({ ...rejectReasons, [slang]: event.target.value })}
                      />
                    </label>
                  ) : null}
                  <button
                    type="button"
                    className={`wb-btn ${opened === 'reject' ? 'wb-btn--danger' : 'wb-btn--fill'}`}
                    aria-label={`确认${confirmLabel} ${slang}`}
                    disabled={isReviewing || (opened === 'merge' && !mergeTargets[slang])}
                    onClick={() => opened && void confirmPanel(slang, opened)}
                  >
                    {reviewingSlang === slang ? '正在提交…' : `确认${confirmLabel}`}
                  </button>
                </Fold>
              </li>
            );
          })}
        </ul>
      ) : null}

      {!loading && !error ? (
        <div className="lexicon-server">
          <label className="wb-field">
            <span className="wb-field__label">服务器审核 Token（可选）</span>
            <Input.Password
              aria-label="服务器审核 Token（可选）"
              value={reviewToken}
              placeholder="服务器设置 LEXICON_REVIEW_TOKEN 时填写"
              autoComplete="off"
              onChange={(event) => setReviewToken(event.target.value)}
            />
          </label>
          <p className="wb-note">本地演示可留空；部署环境开启服务端审核 Token 后再填写。</p>
          <h3>命令行备用入口</h3>
          <p className="wb-note">页面不可用时再使用；正常审核直接在这里点通过、合并或驳回。</p>
          <code className="wb-code">uv run python scripts/review-lexicon.py</code>
        </div>
      ) : null}
    </Drawer>
  );
}

function formatMainTermOption(term: MainTerm): string {
  if (term.aliases.length === 0) {
    return term.word;
  }
  return `${term.word}（${term.aliases.join('、')}）`;
}
