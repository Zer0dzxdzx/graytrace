import { useState } from 'react';
import type { MainTerm } from '../../api/lexicon';
import SearchBox from '../../components/SearchBox';
import { markText } from '../../utils/marks';
import { searchTerms } from './searchTerms';
import type { Done } from './useLexicon';

/** 把找到的字标出来 */
const marked = (text: string, query: string) =>
  markText(text, [query.trim()]).map((piece, i) =>
    piece.marked ? <mark key={i}>{piece.text}</mark> : piece.text,
  );

interface TermsProps {
  terms: MainTerm[];
  version: string | null;
  log: Done[];
}

/** 已经收录的词，刚动过的排在最前面。 */
function Terms({ terms, version, log }: TermsProps) {
  const [query, setQuery] = useState('');
  const changeOf = (word: string) =>
    log.find(({ changed }) => changed?.word === word)?.changed?.how;
  const found = searchTerms(terms, query).sort(
    (a, b) => Number(!changeOf(a.word)) - Number(!changeOf(b.word)),
  );

  return (
    <section className="lex-terms" aria-label="已收录的词">
      <div className="lex-bar">
        <h2 className="ui-sub">
          已收录 {terms.length} 个词{version ? <small>词库版本 {version}</small> : null}
        </h2>
        <SearchBox label="查一个词" value={query} onChange={setQuery} />
      </div>
      <ul>
        {found.map(({ word, aliases }) => {
          const change = changeOf(word);
          return (
            <li key={word}>
              <b>
                {marked(word, query)}
                {change ? <i>{change}</i> : null}
              </b>
              <span>{aliases.length > 0 ? marked(aliases.join('、'), query) : '没有变体'}</span>
            </li>
          );
        })}
      </ul>
      {found.length === 0 ? (
        <p className="ui-none" role="status">
          词库里没有这个词。
        </p>
      ) : null}
    </section>
  );
}

export default Terms;
