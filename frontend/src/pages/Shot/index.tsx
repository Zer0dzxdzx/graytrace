import './style.css';
import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useCreateCase } from '../../case/useCreateCase';
import Running from '../../components/Running';
import { notice, routes } from '../../routes';
import RecentCases from '../Import/RecentCases';
import Desk from './Desk';
import { useShot } from './shotStore';
import Waiting from './Waiting';

/** 核对截图。图从导入页放进来，只在内存里。 */
function ShotPage() {
  const { running, ...rest } = useCreateCase();
  const isEmpty = useShot((state) => state.picture === null);
  const hasLines = useShot((state) => state.lines.length > 0);
  // 只看刚打开的时候：分析完清空时，页面正要换到案件，不能又跳回导入
  const [wasEmpty] = useState(isEmpty);

  if (wasEmpty)
    return (
      <Navigate
        to={routes.import}
        replace
        state={notice('截图不保存，刷新或分析完就没了。要核对，请重新选一张。')}
      />
    );
  if (running)
    return (
      <div className="ui-desk">
        <Running {...running} />
        <RecentCases />
      </div>
    );
  if (isEmpty) return null;
  return hasLines ? <Desk {...rest} /> : <Waiting />;
}

export default ShotPage;
