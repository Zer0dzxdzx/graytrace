import type { MainTerm } from '../../api/lexicon';

/** 词本身和它的变体都找，不分大小写。 */
export function searchTerms(terms: MainTerm[], query: string): MainTerm[] {
  const wanted = query.trim().toLowerCase();
  return terms.filter(({ word, aliases }) =>
    [word, ...aliases].some((text) => text.toLowerCase().includes(wanted)),
  );
}
