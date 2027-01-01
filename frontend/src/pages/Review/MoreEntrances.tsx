import { useState } from 'react';
import { Link } from 'react-router-dom';
import Fold from '../../components/Fold';

const ENTRANCES = [
  { to: '/collectors', label: '去采集中心生成案件' },
  { to: '/import', label: '去导入 / 分析' },
  { to: '/dashboard', label: '返回看板' },
];

function MoreEntrances() {
  const [open, setOpen] = useState(false);
  return (
    <div className="review-more">
      <button type="button" className="wb-link" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起更多入口' : '更多入口'}
      </button>
      <Fold open={open}>
        <ul>
          {ENTRANCES.map((entrance) => (
            <li key={entrance.to}>
              <Link className="wb-link" to={entrance.to}>{entrance.label}</Link>
            </li>
          ))}
        </ul>
      </Fold>
    </div>
  );
}

export default MoreEntrances;
