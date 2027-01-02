import { useId } from 'react';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import { useSubmit } from './useSubmit';

interface DeleteAskProps {
  title: string;
  onDelete: () => Promise<void>;
  onClose: () => void;
}

/** 删之前在这一行里问一句。先选中的是「取消」，连按两下回车不会误删。 */
function DeleteAsk({ title, onDelete, onClose }: DeleteAskProps) {
  const noteId = useId();
  const { isBusy, problem, submit } = useSubmit(onDelete);
  useShortcuts({ Escape: isBusy ? undefined : onClose });
  return (
    <div
      className="cases-ask"
      role="group"
      aria-label={`删除「${title}」`}
      aria-describedby={noteId}
    >
      <p id={noteId}>
        <b>删除这个案件？</b>
        <span>材料和处理记录会一起删掉，找不回来。</span>
      </p>
      <div className="cases-acts">
        <button type="button" className="ui-btn cases-delete" disabled={isBusy} onClick={submit}>
          {isBusy ? '正在删除…' : '删除'}
        </button>
        <button
          type="button"
          className="ui-btn ui-btn--quiet"
          autoFocus
          disabled={isBusy}
          onClick={onClose}
        >
          取消
        </button>
      </div>
      {problem ? (
        <p className="cases-problem" role="alert">
          没删掉：{problem}
        </p>
      ) : null}
    </div>
  );
}

export default DeleteAsk;
