import { useState, type ReactNode } from 'react';
import type { AnalysisRunResult } from '../../api/analyze';
import type { ReviewDecision, ReviewDecisionValue, ReviewTargetType } from '../../api/cases';
import { Confidence, QcMark } from '../../components/Marks';
import { useChanged } from '../../components/Marks/motion';
import Section from '../../components/Section';
import { markText, quotesFor } from '../../components/SourceStrip/quotes';
import { decisionLabel } from './labels';
import Pages from './Pages';

/** 数十条全部铺开，页面会变成一整面按钮 */
const PAGE_SIZE = 8;
/** 出自好几条材料时，先列出前两条的原文 */
const QUOTE_LIMIT = 2;

/** 一条待复核的内容：一个风险、一个实体或一条关系。 */
export interface ReviewItem {
  /** risk:编号，和复核记录对得上 */
  key: string;
  type: ReviewTargetType;
  id: string;
  /** 朗读和提示里用的名字 */
  label: string;
  name: ReactNode;
  kind: ReactNode;
  confidence: number;
  evidenceIds: string[];
  /** 要在原文里标出来的字 */
  phrases?: string[];
  /** 原文下面的一行说明 */
  why: ReactNode;
}

export interface SaveState {
  key: string;
  decision: ReviewDecisionValue;
  /** 有内容表示没存上 */
  error?: string;
}

interface ReviewTableProps {
  title: string;
  /** 「风险」「实体」「关系」，用在按钮的朗读文字里 */
  noun: string;
  nameHead: string;
  kindHead: string;
  items: ReviewItem[];
  /** 没有内容可列时的话 */
  empty: string;
  data: AnalysisRunResult;
  decisions: Map<string, ReviewDecision>;
  pickedKey?: string;
  save: SaveState | null;
  onPick: (key: string) => void;
  onDecide: (item: ReviewItem, decision: ReviewDecisionValue) => void;
}

/** 每条材料的整句原文只写一遍，几处依据一起标出来。 */
function EvidenceSummary({ data, item }: { data: AnalysisRunResult; item: ReviewItem }) {
  const quotes = quotesFor(data, item.evidenceIds, item.phrases).filter((quote) => quote.text);
  const known = new Set(data.evidenceItems.filter((evidence) => evidence.quoteMasked).map((evidence) => evidence.id));
  const missing = [...new Set(item.evidenceIds)].filter((id) => !known.has(id)).length;
  return (
    <>
      {quotes.length === 0 ? <p className="wb-meta">未找到证据摘录</p> : null}
      {quotes.slice(0, QUOTE_LIMIT).map((quote) => (
        <p key={quote.key} className="review-quoted">
          <b>{quote.label}</b>
          {markText(quote.text, quote.marks).map((piece, i) => (piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text))}
        </p>
      ))}
      {quotes.length > QUOTE_LIMIT ? <p className="wb-meta">{`另 ${quotes.length - QUOTE_LIMIT} 条材料`}</p> : null}
      {missing > 0 ? <p className="wb-meta">{`另 ${missing} 条证据摘录缺失`}</p> : null}
    </>
  );
}

function DecisionState({ decision }: { decision?: ReviewDecision }) {
  // 这一行刚改了决定，标记就画一遍；打开页面时已有的决定直接显示
  const justDecided = useChanged(decision?.decision);
  if (!decision) return <span className="wb-meta">待复核</span>;
  const known = decision.decision === 'approved' || decision.decision === 'rejected';
  return (
    <>
      <span className="review-state">
        {known ? <QcMark key={decision.decision} passed={decision.decision === 'approved'} draw={justDecided} /> : null}
        <strong>{decisionLabel(decision.decision)}</strong>
      </span>
      {decision.correctedValueMasked ? <p className="review-note">{`修正为：${decision.correctedValueMasked}`}</p> : null}
      {decision.note ? <p className="review-note">{`备注：${decision.note}`}</p> : null}
    </>
  );
}

function SaveError({ message }: { message: string }) {
  return (
    <p className="review-error" role="alert">
      <strong>没有保存。</strong>
      <span>{message}</span>
    </p>
  );
}

function ReviewTable({ title, noun, nameHead, kindHead, items, empty, data, decisions, pickedKey, save, onPick, onDecide }: ReviewTableProps) {
  const [page, setPage] = useState(1);
  // 筛选后条目变少，页码可能超出范围
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
  const rows = items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const saving = save !== null && !save.error;
  // 出错的那一行可能已经被筛掉或翻过去了，这时把错误写在表格上面
  const strayError = save?.error && save.key.startsWith(`${items[0]?.type}:`) && !rows.some((row) => row.key === save.key) ? save.error : null;

  function action(item: ReviewItem, index: number, decision: ReviewDecisionValue, verb: string) {
    const isThis = saving && save.key === item.key && save.decision === decision;
    return (
      <button
        type="button"
        aria-label={`${verb}${noun} ${item.label} 第 ${index + 1} 行`}
        aria-pressed={decisions.get(item.key)?.decision === decision}
        aria-busy={isThis || undefined}
        // 正在保存的按钮只标 aria-disabled，键盘焦点才不会丢
        aria-disabled={isThis || undefined}
        disabled={saving && !isThis}
        onClick={() => {
          if (!saving) onDecide(item, decision);
        }}
      >
        {isThis ? '保存中' : verb}
      </button>
    );
  }

  return (
    <Section title={title} className="review-block" extra={<span>{`${items.length} 条`}</span>}>
      {strayError ? <SaveError message={strayError} /> : null}
      {items.length === 0 ? <p className="wb-note">{empty}</p> : (
        <table className="wb-table review-table">
          <thead>
            <tr>
              <th>{nameHead}</th>
              <th>{kindHead}</th>
              <th>证据摘录</th>
              <th className="wb-table__num">置信度</th>
              <th>状态</th>
              <th>复核</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item, index) => (
              <tr key={item.key} className={item.key === pickedKey ? 'is-picked' : undefined}>
                <td className="review-table__name">
                  <button type="button" className="wb-table__pick" aria-pressed={item.key === pickedKey} onClick={() => onPick(item.key)}>
                    {item.name}
                  </button>
                </td>
                <td className="review-table__kind">{item.kind}</td>
                <td className="review-table__quote"><EvidenceSummary data={data} item={item} /></td>
                <td className="review-table__sure wb-table__num"><Confidence value={item.confidence} /></td>
                <td className="review-table__state"><DecisionState decision={decisions.get(item.key)} /></td>
                <td className="review-table__act">
                  <div className="wb-seg" role="group" aria-label={`复核${noun} ${item.label}`}>
                    {action(item, index, 'approved', '通过')}
                    {action(item, index, 'rejected', '驳回')}
                  </div>
                  {save?.error && save.key === item.key ? <SaveError message={save.error} /> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <Pages current={current} total={items.length} pageSize={PAGE_SIZE} onChange={setPage} />
    </Section>
  );
}

export default ReviewTable;
