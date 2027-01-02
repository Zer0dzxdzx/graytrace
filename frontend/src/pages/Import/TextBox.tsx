import type { BatchItem } from '../../case/useCreateCase';
import FileButton from '../../components/FileButton';
import Icon from '../../components/Icon';
import { useDraft, useDraftItems } from './draft';

function FileContent({ name, items }: { name: string; items: BatchItem[] }) {
  return (
    <>
      <p className="ui-tip import-file">
        <span>
          {name}，{items.length} 条
        </span>
        <button type="button" className="ui-link" onClick={() => useDraft.setState({ file: null })}>
          拿掉
        </button>
      </p>
      <ol className="run-items import-box__items" aria-label={`${name} 里的内容`} tabIndex={0}>
        {items.map(({ content }, i) => (
          <li key={i}>
            <small>{i + 1}</small>
            <p>{content || '（空的）'}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

interface TextBoxProps {
  /** 刚选的文件为什么没读进来 */
  fileProblem: string | null;
  isBusy: boolean;
  onFile: (file: File) => void;
  onStart: () => void;
}

/** 贴文字的大框，也能选 JSON、TXT 文件。有几条、哪条有问题，边贴边说。 */
function TextBox({ fileProblem, isBusy, onFile, onStart }: TextBoxProps) {
  const { text, file, origin } = useDraft();
  const { items, problems, blankNote, isBrokenJson, isChatLog, isReady } = useDraftItems();
  const notes = [
    fileProblem,
    isBrokenJson
      ? '看着像 JSON，但读不出来，要写成 [{"content": "原话"}] 这样。现在按普通文字算，一行一条。'
      : null,
    isChatLog ? '有名字和时间的那几行不算材料：时间记在它下面那条上，名字不留。' : null,
    blankNote,
    ...problems,
  ].filter((note) => note !== null);

  return (
    <section className="import-box" aria-label="贴文字">
      {file ? (
        <FileContent {...file} />
      ) : (
        <div className="import-box__text">
          <textarea
            aria-label="聊天记录，一行算一条"
            placeholder={'粘贴聊天记录、群公告或线索\n一行算一条'}
            spellCheck={false}
            value={text}
            onChange={({ target }) => useDraft.setState({ text: target.value })}
          />
        </div>
      )}
      {notes.length > 0 ? (
        <div className="ui-tip" role="status">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      ) : null}
      {items.length > 0 ? (
        <label className="import-from">
          这批从哪来的
          <input
            type="text"
            maxLength={60}
            placeholder="可以不填，比如：工单 0521"
            value={origin}
            onChange={({ target }) => useDraft.setState({ origin: target.value })}
          />
        </label>
      ) : null}
      <div className="import-box__bar">
        <FileButton className="ui-btn ui-btn--quiet" accept=".json,.txt" onPick={onFile}>
          <Icon name="file" />
          导入 JSON 或 TXT
        </FileButton>
        {items.length === 0 ? <small className="ui-hint">先贴一段，或用下面的样例</small> : null}
        <button
          type="button"
          className="ui-btn ui-btn--fill"
          disabled={!isReady}
          aria-busy={isBusy}
          onClick={onStart}
        >
          {items.length > 0 ? `开始分析 ${items.length} 条` : '开始分析'}
        </button>
      </div>
    </section>
  );
}

export default TextBox;
