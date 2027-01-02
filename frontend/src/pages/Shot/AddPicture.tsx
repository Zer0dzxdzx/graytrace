import { useState } from 'react';
import FileButton from '../../components/FileButton';
import Icon from '../../components/Icon';
import Waited from '../../components/Running/Waited';
import { messageOf } from '../../utils/errors';
import { useIncoming } from '../Import/useIncoming';
import { addPicture, useShot } from './shotStore';

/** 再加一张截图：点按钮、拖进来、粘贴都行。 */
function AddPicture() {
  const since = useShot((state) => state.since);
  const [problem, setProblem] = useState<string | null>(null);

  function add(file: File) {
    setProblem(null);
    addPicture(file).catch((error: unknown) =>
      setProblem(messageOf(error, '这张图打不开，换一张试试')),
    );
  }
  const isDragging = useIncoming({
    onFile: add,
    onText: () => setProblem('这里只能加图。要贴文字，请回到「导入」。'),
  });

  function hint() {
    if (problem) return problem;
    if (since !== null)
      return (
        <>
          正在认新的一张
          <Waited since={since} />
        </>
      );
    return <span className="ui-desktop">{isDragging ? '松手就加进来' : '拖进来、粘贴也行'}</span>;
  }

  return (
    <div className={isDragging ? 'shot-tools is-dragging' : 'shot-tools'}>
      <FileButton className="ui-btn" accept="image/*" onPick={add}>
        <Icon name="plus" />
        再加一张截图
      </FileButton>
      <span className="ui-hint" role="status">
        {hint()}
      </span>
    </div>
  );
}

export default AddPicture;
