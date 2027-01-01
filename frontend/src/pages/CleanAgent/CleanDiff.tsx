import { useMemo, useState } from 'react';
import type { CleanIntel, RawIntelImportRequest } from '../../../../contracts/generated/types';
import { QcMark } from '../../components/Marks';
import { alignTexts, diffPair, type TextPiece } from '../../utils/maskDiff';

/** 小批量全部列出；更大的批次先列几条，要看再展开，避免一次对比几百条长文本。 */
const SMALL_BATCH = 8;
const PREVIEW_LIMIT = 5;

interface CleanDiffProps {
  rawInputs: RawIntelImportRequest[];
  cleanIntels: CleanIntel[];
}

function Pieces({ pieces, as: Mark }: { pieces: TextPiece[]; as: 'del' | 'mark' }) {
  return (
    <>
      {pieces.map((piece, i) => (piece.changed ? <Mark key={i}>{piece.text}</Mark> : <span key={i}>{piece.text}</span>))}
    </>
  );
}

/** 原文和脱敏后逐条并排，左边一条线把这一批材料按顺序串起来。被删掉的划掉，打码后的内容涂黑。 */
export default function CleanDiff({ rawInputs, cleanIntels }: CleanDiffProps) {
  const [expanded, setExpanded] = useState(false);
  const canFold = rawInputs.length > SMALL_BATCH;
  const folded = canFold && !expanded;

  // 编号只给保留下来的材料，和看板、报告里的「材料 N」是同一条
  const all = useMemo(() => {
    const cleanTexts = cleanIntels.map((item) => item.cleanTextMasked);
    return alignTexts(rawInputs.map((item) => item.content), cleanTexts).map((index, order) => {
      const raw = rawInputs[order].content;
      const clean = index === null ? null : cleanTexts[index];
      return { order, raw, clean, number: index === null ? null : index + 1, same: raw === clean };
    });
  }, [rawInputs, cleanIntels]);
  // 只露几条时先挑有改动的，挑出来的仍按原来的先后排
  const rows = useMemo(() => {
    const shown = folded ? [...all].sort((a, b) => Number(a.same) - Number(b.same)).slice(0, PREVIEW_LIMIT).sort((a, b) => a.order - b.order) : all;
    return shown.map((row) => ({ ...row, pieces: row.clean === null ? null : diffPair(row.raw, row.clean) }));
  }, [all, folded]);

  return (
    <div className="clean-diff">
      {all.every((row) => row.same) ? (
        <p className="wb-note">原始文本与脱敏后文本无差异</p>
      ) : (
        <p className="clean-diff__key wb-note">
          <span><del>划掉</del> 本次删去的原文</span>
          <span><mark>涂黑</mark> 打码后的内容</span>
        </p>
      )}
      <div className="clean-diff__head" aria-hidden="true">
        <span>原始文本</span>
        <span>脱敏后</span>
      </div>
      <ol className={folded ? 'clean-diff__more' : undefined}>
        {rows.map(({ order, raw, number, same, pieces }) => (
          <li key={order} className={pieces ? undefined : 'clean-diff__gone'}>
            <b>{pieces ? `材料 ${number}` : <><QcMark passed={false} />已去除</>}</b>
            <p>
              <span className="visually-hidden">原始文本：</span>
              {pieces ? <Pieces pieces={pieces.raw} as="del" /> : raw}
            </p>
            <p>
              <span className={`visually-hidden${pieces && !same ? ' clean-diff__side' : ''}`}>脱敏后：</span>
              {!pieces && <span className="clean-diff__none">重复，或来源不允许使用</span>}
              {same && <span className="clean-diff__none">没有改动</span>}
              {pieces && !same && <Pieces pieces={pieces.clean} as="mark" />}
            </p>
          </li>
        ))}
      </ol>
      {canFold ? (
        <div className="clean-diff__rest">
          <button type="button" className="wb-btn wb-btn--small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? `只看 ${PREVIEW_LIMIT} 条` : `显示全部 ${all.length} 条`}
          </button>
          {folded ? <span className="wb-note">{`先列出 ${rows.length} 条，有改动的优先`}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
