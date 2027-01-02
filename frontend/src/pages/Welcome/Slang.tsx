import { Phrases } from './text';
import type { Copy, SlangRow } from './content';

/**
 * 每个新词一条线，都要先经过同一道人工判断。
 * 入库 = 通到新的一站；并入 = 和词库里已有的一条线接在同一站；驳回 = 灰色虚线和一个叉。
 */
function Lane({ verdict }: { verdict: SlangRow['verdict'] }) {
  return (
    <svg className={`gt-lane gt-lane--${verdict}`} aria-hidden="true">
      <line
        className="gt-line--word"
        x1="0"
        y1="24"
        x2={verdict === 'reject' ? '46%' : '100%'}
        y2="24"
        pathLength="1"
      />
      {verdict === 'pass' && (
        <>
          <circle className="gt-wait" cx="100%" cy="24" r="12" />
          <circle cx="100%" cy="24" r="12" pathLength="1" />
        </>
      )}
      {verdict === 'merge' && (
        <>
          <line className="gt-line--known" x1="74%" y1="43" x2="100%" y2="43" />
          <svg x="100%" y="0" overflow="visible">
            <rect x="-14" y="10" width="28" height="47" rx="14" />
          </svg>
        </>
      )}
      {verdict === 'reject' && (
        <>
          <svg x="100%" y="0" width="100%" overflow="visible">
            <line className="gt-line--fail" x1="-26" y1="24" x2="-54%" y2="24" />
          </svg>
          <svg x="100%" y="0" overflow="visible">
            <path className="gt-cross" d="m-10 14 20 20" pathLength="1" />
            <path className="gt-cross" d="m10 14-20 20" pathLength="1" />
          </svg>
        </>
      )}
    </svg>
  );
}

function Slang({ copy: t }: { copy: Copy }) {
  return (
    <div className="gt-slang">
      <p className="gt-slang__heads" aria-hidden="true">
        {t.slangHeads.map((head) => (
          <span key={head}>{head}</span>
        ))}
      </p>
      <ul>
        {t.slang.map((row) => (
          <li key={row.word}>
            <strong className="gt-slang__word" lang="zh-CN">
              {row.word}
            </strong>
            <Lane verdict={row.verdict} />
            <p>
              <b>{row.label}</b>{' '}
              <span>
                <Phrases text={row.why} />
              </span>
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default Slang;
