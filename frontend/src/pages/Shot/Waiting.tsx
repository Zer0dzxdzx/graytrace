import { Link } from 'react-router-dom';
import EmptyPage from '../../components/EmptyPage';
import ErrorStrip from '../../components/ErrorStrip';
import PageTitle from '../../components/PageTitle';
import Waited from '../../components/Running/Waited';
import { routes } from '../../routes';
import RecentCases from '../Import/RecentCases';
import Picture from './Picture';
import { openSample, readAgain, useShot } from './shotStore';

function NoProgram() {
  return (
    <EmptyPage
      title="这台服务器认不了截图"
      actions={
        <>
          <Link className="ui-btn ui-btn--fill" to={routes.import}>
            去贴文字
          </Link>
          <button type="button" className="ui-btn" onClick={() => void openSample()}>
            看看样例图
          </button>
        </>
      }
    >
      服务器上没装认字的程序。可以先把聊天里的文字复制过来贴上。
    </EmptyPage>
  );
}

function NoText() {
  return (
    <EmptyPage
      title="这张图里没认出字"
      actions={
        <Link className="ui-btn ui-btn--fill" to={routes.import}>
          换一张，或者贴文字
        </Link>
      }
    >
      换一张清楚点的截图，别缩小，也别拍屏幕。
    </EmptyPage>
  );
}

/** 一条都还没认出来：正在认、没认成、图上没有字。 */
function Waiting() {
  const { picture, since, failed, isSample } = useShot();
  if (failed?.isMissing) return <NoProgram />;
  if (!picture || (since === null && !failed)) return <NoText />;
  return (
    <div className="ui-desk">
      <section className="ui-stage">
        <div className="ui-headrow" role="status">
          <PageTitle
            title={failed ? '这张图没认出来' : isSample ? '正在打开样例图' : '正在认图里的字'}
          />
          {since === null ? null : <Waited since={since} />}
        </div>
        <p className="ui-lead">认完以后，找到的号码会涂黑，再由你一条条核对。</p>
        {failed ? (
          <ErrorStrip title="认字没成功，图还在。" onRetry={readAgain}>
            {failed.problem}
          </ErrorStrip>
        ) : null}
        <div className="shot-desk">
          <Picture picture={picture} />
        </div>
      </section>
      <RecentCases />
    </div>
  );
}

export default Waiting;
