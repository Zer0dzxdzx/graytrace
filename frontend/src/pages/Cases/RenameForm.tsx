import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { fitTitle, MAX_TITLE } from '../../case/title';
import { useSubmit } from './useSubmit';

interface RenameFormProps {
  title: string;
  onSave: (title: string) => Promise<void>;
  onClose: () => void;
}

/** 在列表里直接改名：回车保存，Esc 取消。 */
function RenameForm({ title, onSave, onClose }: RenameFormProps) {
  const [text, setText] = useState(title);
  const name = fitTitle(text);
  const { isBusy, problem, submit } = useSubmit(async () => {
    if (name !== title) await onSave(name);
    onClose();
  });

  function save(event: FormEvent) {
    event.preventDefault();
    if (name && !isBusy) void submit();
  }

  function leave({ key, nativeEvent }: KeyboardEvent) {
    if (key === 'Escape' && !nativeEvent.isComposing) onClose();
  }

  return (
    <form className="cases-rename" onSubmit={save} onKeyDown={leave}>
      <input
        aria-label="案件名字"
        autoFocus
        maxLength={MAX_TITLE}
        value={text}
        onChange={({ target }) => setText(target.value)}
        onFocus={({ target }) => target.select()}
      />
      <div className="cases-acts">
        <button type="submit" className="ui-btn ui-btn--fill" disabled={!name || isBusy}>
          {isBusy ? '正在保存…' : '保存'}
        </button>
        <button type="button" className="ui-btn ui-btn--quiet" onClick={onClose}>
          取消
        </button>
      </div>
      {problem ? (
        <p className="cases-problem" role="alert">
          没改成：{problem}
        </p>
      ) : null}
    </form>
  );
}

export default RenameForm;
