import { useState } from 'react';
import type { MainTerm } from '../../api/lexicon';
import SearchBox from '../../components/SearchBox';
import ReviewForm, { type Gate } from './ReviewForm';
import { searchTerms } from './searchTerms';

const MAX_SIMILAR = 4;
const MAX_FOUND = 6;

/** 没搜的时候，先列出和新词有一样的字的词。 */
function choicesFor(slang: string, terms: MainTerm[], query: string): MainTerm[] {
  if (query.trim()) return searchTerms(terms, query).slice(0, MAX_FOUND);
  return terms
    .filter(({ word }) => [...slang].some((letter) => word.includes(letter)))
    .slice(0, MAX_SIMILAR);
}

interface MergeFormProps extends Gate {
  slang: string;
  terms: MainTerm[];
  onClose: () => void;
}

/** 新词是某个已有的词的另一种写法：先选是哪个词，再确定。 */
function MergeForm({ slang, terms, ...rest }: MergeFormProps) {
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<string | null>(null);
  const choices = choicesFor(slang, terms, query);

  return (
    <ReviewForm
      question={`「${slang}」是哪个词的变体？`}
      how={target === null ? null : { action: 'merge', target }}
      confirm={`并到「${target}」`}
      {...rest}
    >
      <SearchBox label="找一个词" value={query} onChange={setQuery} />
      <div className="lex-choices" role="group" aria-label="并到哪个词">
        {choices.map(({ word }) => (
          <button
            key={word}
            type="button"
            className="ui-btn"
            aria-pressed={word === target}
            onClick={() => setTarget(word)}
          >
            {word}
          </button>
        ))}
        {choices.length === 0 ? (
          <p className="ui-hint" role="status">
            {query.trim() ? '词库里没有这个词，换一个试试。' : '没有相近的词，在上面找一个。'}
          </p>
        ) : null}
      </div>
    </ReviewForm>
  );
}

export default MergeForm;
