import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { Phrases } from './text';
import type { Copy, RelationLine } from './content';

/** 左边的线往下走，每一步是一站。前两步是材料和选中的那条，从关系绑定起多出两种关系。 */
function Step({
  name,
  how,
  body,
  children,
}: {
  name: string;
  how: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <li className="gt-step">
      <span className="gt-rail" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
      <div className="gt-step__text">
        <h3>{name}</h3>
        <p className="gt-step__how">{how}</p>
        <p>
          <Phrases text={body} />
        </p>
      </div>
      <div className="gt-panel">{children}</div>
    </li>
  );
}

/** 一句原文，圈出来的词下面写着它是哪一类。`{类别:词}` 是圈出来的词。 */
function Tagged({ text }: { text: string }) {
  let nth = 0;
  return (
    <p className="gt-tagged">
      {text.split('|').map((phrase) => (
        <span key={phrase}>
          {phrase.split(/(\{.+?\})/).map((part, i) => {
            const found = /^\{(.+?):(.+)\}$/.exec(part);
            return found ? (
              <b key={i} style={{ '--nth': nth++ } as CSSProperties}>
                {found[2]}
                <small>{found[1]}</small>
              </b>
            ) : (
              part
            );
          })}
        </span>
      ))}
    </p>
  );
}

function Relations({ copy: t }: { copy: Copy }) {
  const s = t.steps.link;
  const text = (line: RelationLine, i: number) => {
    const pair = [line.stops[i], line.stops[i + 1]];
    if (line.arrows[i] < 0) pair.reverse();
    return s.relationText(pair[0], s.kinds[line.kind], pair[1], line.source);
  };
  return (
    <ul className="gt-relations">
      {s.lines.map((line) => (
        <li key={line.source} className={`gt-relation gt-relation--${line.kind}`}>
          <div className="gt-relation__line" data-arrows={line.arrows.join(' ')} aria-hidden="true">
            {line.stops.map((stop, i) => (
              <span key={stop} className="gt-relation__stop">
                <i className="gt-ring" />
                {i < line.arrows.length && (
                  <svg className={line.arrows[i] < 0 ? 'gt-flip' : undefined} viewBox="0 0 10 14">
                    <path d="m2.5 2.5 4.5 4.5-4.5 4.5" />
                  </svg>
                )}
                <strong>{stop}</strong>
              </span>
            ))}
          </div>
          <p aria-hidden="true">
            <b>{s.kinds[line.kind]}</b> {s.from(line.source)}
          </p>
          <ul className="gt-sr">
            {line.arrows.map((_, i) => (
              <li key={i}>{text(line, i)}</li>
            ))}
          </ul>
        </li>
      ))}
      <li className="gt-relation gt-relation--none">
        <div className="gt-relation__line" aria-hidden="true">
          <span className="gt-relation__stop">
            <i className="gt-ring" />
          </span>
        </div>
        <strong>{s.none[0]}</strong>
        <p>{s.none[1]}</p>
      </li>
    </ul>
  );
}

/** 接得上原文的，蓝线通到站；接不上的，灰色虚线和一个叉。 */
function Verdict({ passed = false }: { passed?: boolean }) {
  return (
    <svg
      className={`gt-verdict${passed ? '' : ' gt-verdict--failed'}`}
      viewBox="0 0 112 34"
      aria-hidden="true"
    >
      <path
        className={passed ? 'gt-line--source' : 'gt-line--fail'}
        d={passed ? 'M0 17h95' : 'M0 17h78'}
        pathLength={passed ? 1 : undefined}
      />
      {passed ? (
        <>
          <circle className="gt-wait" cx="95" cy="17" r="12" />
          <circle cx="95" cy="17" r="12" pathLength="1" />
        </>
      ) : (
        <>
          <path className="gt-cross" d="m86 8 18 18" pathLength="1" />
          <path className="gt-cross" d="M104 8 86 26" pathLength="1" />
        </>
      )}
    </svg>
  );
}

const Masked = ({ kind = '' }: { kind?: string }) => (
  <i className={`gt-cut ${kind}`}>
    <span className="gt-sr"> **** </span>
  </i>
);

function Steps({ copy: t }: { copy: Copy }) {
  const { clean, extract, link, qa } = t.steps;
  return (
    <ol>
      <Step {...clean}>
        <ul className="gt-pair">
          <li>
            <strong>
              {clean.masked[0]}
              <Masked />
              <Phrases text={clean.masked[1]} />
              <span className="gt-nb">
                <Masked kind="gt-cut--wide gt-cut--last" />
                {clean.masked[2]}
              </span>
            </strong>
            <p>
              <Phrases text={clean.maskedNote} />
            </p>
          </li>
          <li>
            <strong>
              <Phrases text={clean.injection} />
            </strong>
            <p>{clean.injectionNote}</p>
          </li>
        </ul>
      </Step>

      <Step {...extract}>
        <Tagged text={extract.sample} />
        <p className="gt-risk">
          <b className="gt-risk__level">{extract.verdict[0]}</b> {extract.verdict[1]}
        </p>
        <div className="gt-entities">
          <p>{extract.total}</p>
          <dl>
            {extract.groups.map((g) => (
              <div key={g.label}>
                <dt>
                  {g.label} {g.items.length}
                </dt>
                <dd>
                  {g.items.map((item, i) => (
                    // 逗号后面的空格放在外面，才能在那里换行
                    <Fragment key={i}>
                      <span className="gt-nb">
                        {item}
                        {i < g.items.length - 1 && extract.comma.trim()}
                      </span>
                      {extract.comma.endsWith(' ') && ' '}
                    </Fragment>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Step>

      <Step {...link}>
        <Relations copy={t} />
      </Step>

      <Step {...qa}>
        <ul className="gt-pair">
          <li>
            <Verdict passed />
            <strong>{qa.passed[0]}</strong>
            <p>{qa.passed[1]}</p>
          </li>
          {qa.errors.map((e) => (
            <li key={e.name}>
              <Verdict />
              <strong>
                {e.sample.split('{n}')[0]}
                {e.sample.includes('{n}') && (
                  <>
                    <Masked kind="gt-cut--last" />
                    {e.sample.split('{n}')[1]}
                  </>
                )}
              </strong>
              <p>
                <b>{e.name}</b>
                <Phrases text={e.rule} />
              </p>
            </li>
          ))}
        </ul>
      </Step>
    </ol>
  );
}

export default Steps;
