import PageTitle from '../PageTitle';

interface LoadingPageProps {
  title: string;
  children: string;
  /** 这一页右边有一栏 */
  hasZone?: boolean;
}

/** 还没读出来：标题和右边那一栏先摆好，内容来了不会整页跳一下。 */
function LoadingPage({ title, children, hasZone = false }: LoadingPageProps) {
  const page = (
    <div className="ui-page">
      <PageTitle title={title} />
      <p className="ui-loading" role="status">
        {children}
      </p>
    </div>
  );
  if (!hasZone) return page;
  return (
    <div className="ui-desk">
      {page}
      <div className="ui-zone" />
    </div>
  );
}

export default LoadingPage;
