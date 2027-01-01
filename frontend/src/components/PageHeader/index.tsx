import type { ReactNode } from 'react';

export interface Figure {
  value: ReactNode;
  /** 紧跟在数字后面，读起来是一句话：22 个实体 */
  label: string;
  /** 只给高危数量用 */
  tone?: 'red';
}

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** 这一页最要紧的 2 到 4 个数 */
  figures?: Figure[];
  /** 页面级操作。有右侧灰区的页面把操作放在灰区顶部，不放这里 */
  extra?: ReactNode;
}

function PageHeader({ title, subtitle, figures, extra }: PageHeaderProps) {
  return (
    <header className="wb-header">
      <div className="wb-header__top">
        <h1>{title}</h1>
        {figures && figures.length > 0 ? (
          <ul className="wb-figures">
            {figures.map((figure) => (
              <li key={figure.label} className={figure.tone === 'red' ? 'wb-figures__red' : undefined}>
                <b>{figure.value}</b>
                {figure.label}
              </li>
            ))}
          </ul>
        ) : null}
        {extra ? <div className="wb-actions">{extra}</div> : null}
      </div>
      {subtitle ? <p className="wb-header__lead">{subtitle}</p> : null}
    </header>
  );
}

export default PageHeader;
