import { Fragment } from 'react';
import { Link } from 'react-router-dom';
import { useCase } from '../../../case/useCase';
import LongText from '../../../components/LongText';
import RiskTag from '../../../components/RiskTag';
import { routes } from '../../../routes';
import { tidy } from '../../../utils/tidy';
import type { PlanRow, PlanTarget } from '../shared/disposalPlan';
import { wrapping } from '../shared/wrapping';

function MessageLink({ n }: { n: number }) {
  const { caseId } = useCase();
  return (
    <Link className="ui-link" to={routes.work(caseId, { m: n })}>
      材料 {n}
    </Link>
  );
}

/** 同一个对象还在别的材料里。 */
function AlsoIn({ numbers }: { numbers: number[] }) {
  const { caseId } = useCase();
  if (numbers.length === 0) return null;
  return (
    <small>
      也在材料{' '}
      {numbers.map((n, i) => (
        <Fragment key={n}>
          {i > 0 ? '、' : ''}
          <Link className="ui-num" to={routes.work(caseId, { m: n })} aria-label={`材料 ${n}`}>
            {n}
          </Link>
        </Fragment>
      ))}
    </small>
  );
}

/** 一个对象：名字、做什么、去掉或放回。去掉以后还留在原处，键盘的位置也不丢。 */
function Target({ target: { entity, action, alsoIn } }: { target: PlanTarget }) {
  const { lockedNote, removeEntity, restoreEntity } = useCase();
  const { id, name, beside, isRemoved } = entity;
  return (
    <li className={isRemoved ? 'is-removed' : undefined}>
      <span className="ac-target__name">
        <b>{name}</b>
        {beside ? <small>{beside}</small> : null}
        <AlsoIn numbers={alsoIn} />
      </span>
      <span className="ac-target__do">{isRemoved ? '去掉了' : action}</span>
      {lockedNote === null ? (
        <button
          type="button"
          className="ui-link"
          aria-label={isRemoved ? `把 ${name} 放回清单` : `把 ${name} 从清单里去掉`}
          onClick={() => (isRemoved ? restoreEntity(id) : removeEntity(id))}
        >
          {isRemoved ? '放回' : '去掉'}
        </button>
      ) : null}
    </li>
  );
}

function Row({
  row: {
    message: { n, origin, text, top },
    targets,
    unclear,
  },
  hasOrigins,
}: {
  row: PlanRow;
  hasOrigins: boolean;
}) {
  return (
    <tr>
      <td>
        <MessageLink n={n} />
        {hasOrigins ? <small>{origin ?? '没填出处'}</small> : null}
      </td>
      <td>
        {targets.length > 0 ? (
          <ul className="ac-targets">
            {targets.map((target) => (
              <Target key={target.entity.id} target={target} />
            ))}
          </ul>
        ) : (
          <span className="ac-none">
            {unclear.length > 0 ? '没有能直接查的，要看原文' : '没有要查的账号或链接'}
          </span>
        )}
      </td>
      <td className="ac-say">
        <LongText className={wrapping(text)}>{tidy(text)}</LongText>
      </td>
      <td>{top ? <RiskTag level={top.riskLevel} /> : <span className="ui-tag">人工补上</span>}</td>
    </tr>
  );
}

/** 每条确认过的材料一行，里面按账号、群、链接排。 */
export function PlanTable({ plan, hasOrigins }: { plan: PlanRow[]; hasOrigins: boolean }) {
  return (
    <table className="ui-table ac-plan">
      <thead>
        <tr>
          <th scope="col">出自</th>
          <th scope="col">要查的对象</th>
          <th scope="col">打码后的原话</th>
          <th scope="col">风险</th>
        </tr>
      </thead>
      <tbody>
        {plan.map((row) => (
          <Row key={row.message.n} row={row} hasOrigins={hasOrigins} />
        ))}
      </tbody>
    </table>
  );
}

/** 认不出是哪一个的对象，单独列出来，不混在要查的里面。 */
export function OriginalTable({ plan }: { plan: PlanRow[] }) {
  const rows = plan.filter(({ unclear }) => unclear.length > 0);
  if (rows.length === 0) return null;
  return (
    <section className="ac-original">
      <h2 className="ui-sub">要看原文</h2>
      <p className="ui-lead">
        这几处认不出是哪一个，没放进上面的清单。回原系统看过原话，再定查什么。
      </p>
      <table className="ui-table ac-unclear">
        <thead>
          <tr>
            <th scope="col">出自</th>
            <th scope="col">认不出的对象</th>
            <th scope="col">为什么</th>
          </tr>
        </thead>
        <tbody>
          {rows.flatMap(({ message, unclear }) =>
            unclear.map(({ entity, why }, i) => (
              <tr key={`${message.n} ${entity.id}`}>
                <td>{i === 0 ? <MessageLink n={message.n} /> : null}</td>
                <td>
                  <b>{entity.name}</b>
                  {entity.beside ? <small>{entity.beside}</small> : null}
                </td>
                <td>{why}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </section>
  );
}
