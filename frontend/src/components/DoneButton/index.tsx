import { useEffect, useRef, useState, type ReactNode } from 'react';
import Icon, { type IconName } from '../Icon';

/** 做完以后，按钮上的字换多久 */
const DONE_MS = 1800;

interface DoneButtonProps {
  icon?: IconName;
  children: ReactNode;
  /** 做完以后换成这几个字：「已复制」 */
  done: string;
  onClick: () => void | Promise<void>;
  onFail?: () => void;
}

/** 按完以后，在按钮上回答一声做好了。 */
function DoneButton({ icon, children, done, onClick, onFail }: DoneButtonProps) {
  const [isDone, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);

  async function run() {
    try {
      await onClick();
    } catch {
      onFail?.();
      return;
    }
    setDone(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setDone(false), DONE_MS);
  }

  return (
    <button type="button" className="ui-btn" onClick={run}>
      {isDone ? <Icon name="tick" /> : icon && <Icon name={icon} />}
      <span aria-live="polite">{isDone ? done : children}</span>
    </button>
  );
}

export default DoneButton;
