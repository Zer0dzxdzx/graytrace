import type { SourceQuote } from '../../components/SourceStrip/quotes';
import type { Picked, PickOwner } from './picked';

interface SourceRefsProps {
  owner: PickOwner;
  quotes: SourceQuote[];
  picked: Picked | null;
  onPick: (owner: PickOwner, source: string) => void;
}

/** 「材料 3」这样的短引用，点了在原文条里看那一句。 */
function SourceRefs({ owner, quotes, picked, onPick }: SourceRefsProps) {
  if (quotes.length === 0) return <span className="wb-meta">没有可核对的原文</span>;
  return (
    <div className="wb-refs">
      {quotes.map((quote) => (
        <button
          key={quote.key}
          type="button"
          className="wb-ref"
          aria-pressed={picked?.from === owner.from && picked.source === quote.key}
          onClick={() => onPick(owner, quote.key)}
        >
          {quote.label}
        </button>
      ))}
    </div>
  );
}

export default SourceRefs;
