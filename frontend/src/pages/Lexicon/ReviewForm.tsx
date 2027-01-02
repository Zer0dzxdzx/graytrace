import { useState, type FormEvent, type ReactNode } from 'react';
import { ApiError } from '../../api/request';
import KeyHint from '../../components/KeyHint';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import { messageOf } from '../../utils/errors';
import type { Review } from './useLexicon';

/** 三种处理共用的：怎么交上去，要不要口令 */
export interface Gate {
  /** 正在存 */
  isBusy: boolean;
  /** 审核口令，只留在这一页里。服务器没要过就是 null */
  pass: string | null;
  onPass: (pass: string) => void;
  onReview: (how: Review) => Promise<void>;
}

interface ReviewFormProps extends Gate {
  question: string;
  /** 还没选好是 null */
  how: Review | null;
  /** 「确定收录」 */
  confirm: string;
  /** 和「确定」同样作用的按键 */
  keyHint?: string;
  children?: ReactNode;
  onClose: () => void;
}

const isRefusal = (error: unknown) => error instanceof ApiError && error.status === 403;

function reasonOf(error: unknown): string {
  const why = messageOf(error, '请稍后再试');
  return isRefusal(error) ? `服务器没有放行（${why}）。有审核口令就填上，再点一次。` : why;
}

/** 词库的改动不能撤销，所以都要再点一次才算。 */
function ReviewForm({
  question,
  how,
  confirm,
  keyHint,
  children,
  isBusy,
  pass,
  onPass,
  onReview,
  onClose,
}: ReviewFormProps) {
  const [problem, setProblem] = useState<string | null>(null);

  async function submit() {
    if (!how || isBusy) return;
    setProblem(null);
    try {
      await onReview(how);
    } catch (error) {
      if (isRefusal(error)) onPass(pass ?? '');
      setProblem(reasonOf(error));
    }
  }

  function press(event: FormEvent) {
    event.preventDefault();
    void submit();
  }

  useShortcuts({
    Escape: isBusy ? undefined : onClose,
    ...(keyHint && { [keyHint]: () => void submit() }),
  });

  return (
    <form className="lex-form" onSubmit={press}>
      <b>{question}</b>
      {children}
      {problem ? (
        <p className="lex-problem" role="alert">
          没存上：{problem}
        </p>
      ) : null}
      {pass === null ? null : (
        <label className="lex-field">
          审核口令
          {/* 刚被拒绝才把焦点放过来，后面几个词已经有口令了 */}
          <input
            type="password"
            autoComplete="off"
            autoFocus={problem !== null}
            value={pass}
            onChange={({ target }) => onPass(target.value)}
          />
        </label>
      )}
      <div className="lex-go">
        {how ? (
          // 焦点留在这里，键盘接着按回车就行；有框要填的，焦点先去框里
          <button
            type="submit"
            className="ui-btn ui-btn--fill"
            autoFocus={!children}
            disabled={isBusy}
            aria-keyshortcuts={keyHint}
          >
            {isBusy ? '正在保存…' : confirm}
            {keyHint && !isBusy ? <KeyHint>{keyHint}</KeyHint> : null}
          </button>
        ) : null}
        <button type="button" className="ui-btn ui-btn--quiet" disabled={isBusy} onClick={onClose}>
          <span>取消</span>
          <KeyHint>Esc</KeyHint>
        </button>
      </div>
    </form>
  );
}

export default ReviewForm;
