import { Link } from 'react-router-dom';
import RiskTag from '../../../components/RiskTag';
import { routes } from '../../../routes';
import { tidy } from '../../../utils/tidy';
import { wrapping } from '../shared/wrapping';
import type { ReportItem } from './caseReport';
import Details from '../../../components/Details';
import type { Fact } from './facts';
import IssueNotes from './IssueNotes';

/** 一条结论靠什么。页面和打印都用它。 */
export function Facts({ facts }: { facts: Fact[] }) {
  return (
    <dl className="rp-facts">
      {facts.map(({ name, lines }) => (
        <div key={name}>
          <dt>{name}</dt>
          {lines.map((line) => (
            <dd key={line} className={wrapping(line)}>
              {tidy(line)}
            </dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

/** 一条确认过的材料：说明、原话，证据点开看。 */
function Article({
  caseId,
  item: { n, anchor, level, kind, texts, quote, facts, issues },
}: {
  caseId: string;
  item: ReportItem;
}) {
  return (
    <article id={anchor} tabIndex={-1} aria-label={`材料 ${n}`} className="rp-item">
      <p className="rp-item__from">
        <Link className="ui-link" to={routes.work(caseId, { m: n })}>
          材料 {n}
        </Link>
      </p>
      <div className="rp-item__main">
        <h2>
          {level ? <RiskTag level={level} /> : null}
          {kind}
        </h2>
        {texts.map((text) => (
          <p key={text} className={wrapping(text)}>
            {tidy(text)}
          </p>
        ))}
        <IssueNotes issues={issues} />
        <Details label="看证据">
          <Facts facts={facts} />
        </Details>
      </div>
      <blockquote className={wrapping(quote)}>{tidy(quote)}</blockquote>
    </article>
  );
}

export default Article;
