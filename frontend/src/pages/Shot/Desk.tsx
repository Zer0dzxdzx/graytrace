import type { CreateCase } from '../../case/useCreateCase';
import ErrorStrip from '../../components/ErrorStrip';
import Icon from '../../components/Icon';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import PageTitle from '../../components/PageTitle';
import Toast from '../../components/Toast';
import Zone from '../../components/Zone';
import AddPicture from './AddPicture';
import Check from './Check';
import LineList from './LineList';
import { isBlank, isOpen, keptOf, repeatedName } from './lines';
import Picture from './Picture';
import { batchOf, closeShot, giveUpReading, pickedOf, readAgain, useShot } from './shotStore';
import { pick, putBack, takeOffName, undo } from './steps';

/** 图送去了哪里、留不留，照实说 */
function Notes() {
  const { isSample, hasWhole } = useShot();
  if (isSample)
    return (
      <p className="shot-note">
        这是样例图，人和号都是编的。字是提前用同一个识别程序认好的，不是现在认的。
      </p>
    );
  return (
    <p className="shot-note">
      {hasWhole
        ? '没找到聊天气泡，只好按行分，分得不对可以拆开、接起来。整张图压成黑白送到服务器认，'
        : '只把气泡剪下来送到服务器认，整张原图不上传，'}
      认完不留底。找到的号码已经涂黑，没认出来的可能还露着。截图只留在这个标签页里，刷新就没了。
    </p>
  );
}

/** 标题下面要先说的：新加的图没认成、识别程序的提醒、像昵称的词 */
function Notices() {
  const { lines, warnings, failed } = useShot();
  const repeated = repeatedName(lines);
  return (
    <>
      {failed ? (
        <ErrorStrip title="新加的那张没认出来。" onRetry={failed.isMissing ? undefined : readAgain}>
          {failed.problem}{' '}
          <button type="button" className="shot-skip" onClick={giveUpReading}>
            不加了
          </button>
        </ErrorStrip>
      ) : null}
      {warnings.map((warning) => (
        <p key={warning} className="ui-tip shot-tip">
          {warning}
        </p>
      ))}
      {repeated ? (
        <p className="ui-tip shot-tip">
          <span>
            「{repeated.name}」出现在 {repeated.count} 条的开头，像是昵称。
          </span>
          <button type="button" className="ui-link" onClick={() => takeOffName(repeated.name)}>
            都去掉
          </button>
        </p>
      ) : null}
    </>
  );
}

/** 左边图，中间改字，右边每一条。 */
function Desk({ isBusy, failed, start }: Omit<CreateCase, 'running'>) {
  const shot = useShot();
  const { picture, lines, shotCount, since, done } = shot;
  const kept = keptOf(lines);
  const picked = pickedOf(shot);
  const at = picked ? kept.indexOf(picked) : 0;
  const openCount = kept.filter(isOpen).length;

  async function analyze() {
    const blank = kept.find(isBlank);
    if (blank) pick(blank.id);
    else if (await start(batchOf(shot))) closeShot({ keepPicture: true });
  }

  const goTo = (i: number) => (kept[i] ? () => pick(kept[i].id) : undefined);
  useShortcuts({
    ArrowUp: goTo(at - 1),
    ArrowDown: goTo(at + 1),
    z: done ? undo : undefined,
    // 从输入框里出来，别的按键才管用
    Escape: () => (document.activeElement as HTMLElement | null)?.blur(),
  });

  return (
    <div className="ui-desk">
      <section className="ui-stage">
        <PageTitle
          title="核对截图里的文字"
          facts={[
            { n: shotCount, unit: '张截图' },
            { n: kept.length, unit: '条文字' },
            { n: openCount, unit: '条要核对' },
          ]}
        />
        {failed ? (
          <ErrorStrip
            title="分析没成功，核对好的都还在。"
            onRetry={() => void analyze()}
            isRetrying={isBusy}
          >
            {failed.problem}
          </ErrorStrip>
        ) : null}
        <Notices />
        <div className="shot-desk">
          {picture ? (
            <Picture picture={picture} lines={kept} picked={picked} onPick={pick} />
          ) : null}
          <div className="shot-side">
            {picked ? <Check line={picked} n={at + 1} /> : null}
            <Notes />
            <AddPicture />
          </div>
        </div>
      </section>
      <Zone
        title={`${kept.length} 条文字`}
        toast={
          done ? (
            <Toast text={done.text} action={{ label: '撤销', onClick: undo, keyHint: 'Z' }} />
          ) : null
        }
        foot={
          <>
            {openCount > 0 ? <p>还有 {openCount} 条没核对</p> : null}
            <button
              type="button"
              className="ui-btn ui-btn--fill"
              disabled={since !== null}
              aria-busy={isBusy}
              onClick={() => void analyze()}
            >
              开始分析 {kept.length} 条<Icon name="right" />
            </button>
          </>
        }
      >
        <LineList lines={lines} picked={picked} onPick={pick} onPutBack={putBack} />
      </Zone>
    </div>
  );
}

export default Desk;
