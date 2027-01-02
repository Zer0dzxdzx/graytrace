import { useEffect, useRef, useState } from 'react';
import {
  acceptLexiconCandidate,
  getLexiconMainTerms,
  getLexiconPending,
  getLexiconStats,
  mergeLexiconCandidate,
  rejectLexiconCandidate,
  type LexiconReviewResult,
  type MainTerm,
  type PendingCandidate,
} from '../../api/lexicon';
import { refreshNewWords } from '../../layouts/AppLayout/newWords';
import { messageOf } from '../../utils/errors';

/** 怎么处理一个新词。target：并到哪个词 */
export type Review =
  | { action: 'accept' }
  | { action: 'merge'; target: string }
  | { action: 'reject'; reason: string };

/** 在这一页处理过的一个新词 */
export interface Done {
  /** 「首单礼」已收录 */
  text: string;
  at: Date;
  /** 词库里因此变了的那个词，怎么变的。不收的没有 */
  changed?: { word: string; how: '刚收录' | '刚并入' };
}

/** 没读出来的是 null */
interface Words {
  pending: PendingCandidate[] | null;
  terms: MainTerm[] | null;
  version: string | null;
}

export interface Lexicon extends Words {
  problem: { title: string; why: string } | null;
  isLoading: boolean;
  /** 正在存一个词的处理结果，先别换别的词 */
  isReviewing: boolean;
  /** 最近处理的在前 */
  log: Done[];
  reload: () => void;
  /** 没存上会抛错。没有放行时 ApiError.status 是 403 */
  review: (slang: string, how: Review, pass?: string) => Promise<void>;
}

function send(slang: string, how: Review, pass?: string): Promise<LexiconReviewResult> {
  if (how.action === 'accept') return acceptLexiconCandidate(slang, pass);
  if (how.action === 'merge') return mergeLexiconCandidate(slang, how.target, pass);
  return rejectLexiconCandidate(slang, how.reason.trim() || undefined, pass);
}

function doneOf(slang: string, how: Review): Done {
  const at = new Date();
  if (how.action === 'accept')
    return { text: `「${slang}」已收录`, at, changed: { word: slang, how: '刚收录' } };
  if (how.action === 'merge')
    return {
      text: `「${slang}」并到「${how.target}」`,
      at,
      changed: { word: how.target, how: '刚并入' },
    };
  return { text: `「${slang}」不收`, at };
}

/** 存上以后先照着改，不用等列表刷新。 */
function applyReview({ pending, terms, version }: Words, slang: string, how: Review): Words {
  const grown =
    how.action === 'accept'
      ? terms && [...terms, { word: slang, aliases: [] }]
      : (terms?.map((term) =>
          how.action === 'merge' && term.word === how.target
            ? { ...term, aliases: [...term.aliases, slang] }
            : term,
        ) ?? null);
  return {
    version,
    terms: grown,
    pending: pending && pending.filter((word) => word.slang !== slang),
  };
}

const valueOf = <T>(result: PromiseSettledResult<T>): T | null =>
  result.status === 'fulfilled' ? result.value : null;

function problemOf(
  pending: PromiseSettledResult<unknown>,
  terms: PromiseSettledResult<unknown>,
  done?: Done,
): Lexicon['problem'] {
  const [failed] = [pending, terms].filter((result) => result.status === 'rejected');
  if (!failed) return null;
  const why = messageOf(failed.reason, '请稍后再试');
  if (done) return { title: `${done.text}，但列表没有刷新。`, why };
  if (pending.status === terms.status) return { title: '词库没有读出来。', why };
  return {
    title:
      failed === pending ? '待审的新词没有读出来。' : '已收录的词没有读出来，先不能并到已有的词。',
    why,
  };
}

/** 词库：等着审的新词，和已经收录的词。 */
export function useLexicon(): Lexicon {
  const [words, setWords] = useState<Words>({ pending: null, terms: null, version: null });
  const [problem, setProblem] = useState<Lexicon['problem']>(null);
  const [isLoading, setLoading] = useState(true);
  const [isReviewing, setReviewing] = useState(false);
  const [log, setLog] = useState<Done[]>([]);
  /** 第几次读。只认最后一次，先发后到的不算 */
  const latest = useRef(0);

  async function load(done?: Done) {
    const turn = ++latest.current;
    setLoading(true);
    const [pending, terms, stats] = await Promise.allSettled([
      getLexiconPending(),
      getLexiconMainTerms(),
      getLexiconStats(),
    ]);
    if (turn !== latest.current) return;
    setWords((old) => ({
      pending: valueOf(pending) ?? old.pending,
      terms: valueOf(terms) ?? old.terms,
      version: valueOf(stats)?.lexiconVersion ?? old.version,
    }));
    setProblem(problemOf(pending, terms, done));
    setLoading(false);
  }

  useEffect(() => {
    void load();
    return () => {
      latest.current += 1;
    };
  }, []);

  async function review(slang: string, how: Review, pass?: string) {
    setReviewing(true);
    try {
      await send(slang, how, pass);
    } finally {
      setReviewing(false);
    }
    const done = doneOf(slang, how);
    setLog((old) => [done, ...old]);
    setWords((old) => applyReview(old, slang, how));
    void refreshNewWords();
    void load(done);
  }

  return { ...words, problem, isLoading, isReviewing, log, reload: () => void load(), review };
}
