import type { SyntheticEvent } from 'react';
import { doubtOf, editText, textOf, type Line } from './lines';

interface EditorProps {
  line: Line;
  onEdit: (line: Line) => void;
  /** 光标停在第几个字前面 */
  onCaret: (at: number) => void;
}

/** 能改的文字。输入框里的字是透明的，看到的是垫在后面的同一段字，这样拿不准的词能标出来。 */
function Editor({ line, onEdit, onCaret }: EditorProps) {
  const text = textOf(line);
  const first = doubtOf(line);
  const sayCaret = ({ currentTarget }: SyntheticEvent<HTMLTextAreaElement>) =>
    onCaret(currentTarget.selectionStart);
  return (
    <div className="shot-edit">
      <p aria-hidden="true">
        {line.parts.map((part, i) =>
          part.kind === 'doubt' ? (
            <mark key={i} className={part === first ? 'is-first' : undefined}>
              {part.text}
            </mark>
          ) : (
            part.text
          ),
        )}
        {/* 最后一行是空行时，也要占住高度 */}
        {'\u200b'}
      </p>
      <textarea
        aria-label="认出来的文字，可以直接改"
        placeholder="这条还空着，对着图补上"
        rows={1}
        spellCheck={false}
        value={text}
        onChange={(event) => {
          onEdit(editText(line, event.target.value));
          sayCaret(event);
        }}
        onSelect={sayCaret}
      />
    </div>
  );
}

export default Editor;
