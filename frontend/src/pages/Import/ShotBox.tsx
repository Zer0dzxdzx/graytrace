import { Link } from 'react-router-dom';
import Icon from '../../components/Icon';
import { routes } from '../../routes';
import FileButton from '../../components/FileButton';

interface ShotBoxProps {
  isDragging: boolean;
  /** 刚选的图为什么打不开 */
  problem: string | null;
  /** 有一张截图还没核对完 */
  isUnfinished: boolean;
  onPick: (file: File) => void;
  onSample: () => void;
}

/** 放截图的框。拖和粘贴由整页接着，不用对准这里。 */
function ShotBox({ isDragging, problem, isUnfinished, onPick, onSample }: ShotBoxProps) {
  return (
    <section
      className={isDragging ? 'import-shot is-dragging' : 'import-shot'}
      aria-labelledby="import-shot"
    >
      <div className="import-shot__pic" aria-hidden="true">
        <div>
          <img src="/sample/preview.webp" alt="" width="840" height="1377" />
        </div>
      </div>
      <div className="import-shot__body">
        <h2 id="import-shot">{isDragging ? '松手就放进来' : '放一张聊天截图'}</h2>
        <p>
          <span className="ui-desktop">拖进来，或者按 Ctrl + V 粘贴。</span>
          自动认字、打码，再一条条核对。
        </p>
        {problem ? (
          <p className="ui-tip" role="alert">
            {problem}
          </p>
        ) : null}
        <FileButton className="ui-btn ui-btn--fill" accept="image/*" onPick={onPick}>
          <Icon name="image" />
          选截图
        </FileButton>
        <p className="import-shot__more">
          {isUnfinished ? (
            <Link className="ui-link" to={routes.shot}>
              接着核对刚才那张
            </Link>
          ) : null}
          <button type="button" className="ui-link" onClick={onSample}>
            用样例图试试
          </button>
        </p>
      </div>
    </section>
  );
}

export default ShotBox;
