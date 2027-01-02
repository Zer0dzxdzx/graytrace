import { Suspense, useEffect, useState } from 'react';
import {
  Link,
  matchPath,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { useStore } from 'zustand';
import { createCase } from '../../api/cases';
import type { CaseSession } from '../../case/session';
import type { CaseState } from '../../case/sync';
import { CaseContext, useCaseSession, type OpenCase } from '../../case/useCase';
import { CLOSED_NOTE, DRAFT_NOTE } from '../../case/words';
import EmptyPage from '../../components/EmptyPage';
import ErrorStrip from '../../components/ErrorStrip';
import LoadingPage from '../../components/LoadingPage';
import { useShortcuts } from '../../components/KeyHint/useShortcuts';
import { DRAFT_ID, isAt, routes } from '../../routes';
import { useAnalysisStore, type CaseDraft } from '../../store/analysisStore';
import { messageOf } from '../../utils/errors';
import { useOnReturn } from '../../utils/useOnReturn';
import { ActionsPage, ReportPage } from '../lazy';

/** 草稿上面的红条：存上以后换成真的案件，还留在同一页。 */
function DraftStrip({ draft }: { draft: CaseDraft }) {
  const navigate = useNavigate();
  const [problem, setProblem] = useState(draft.problem);
  const [isSaving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const { id } = await createCase(draft.title, draft.snapshot);
      const store = useAnalysisStore.getState();
      // 存的这会儿可能去了别的页面，或者又分析了一批，那就只管存好，不把人拉回来
      const { pathname, search, hash } = window.location;
      const isOnDraft = matchPath({ path: routes.work(DRAFT_ID), end: false }, pathname) !== null;
      if (store.draft === draft && isOnDraft) {
        navigate(pathname.replace(routes.work(DRAFT_ID), routes.work(id)) + search + hash, {
          replace: true,
        });
      }
      store.draftSaved(draft, id);
    } catch (error) {
      setProblem(messageOf(error, '案件没有存上'));
      setSaving(false);
    }
  }

  return (
    <ErrorStrip title={`${DRAFT_NOTE}。`} onRetry={save} isRetrying={isSaving}>
      {problem}
    </ErrorStrip>
  );
}

/** 有改动没存上，或者没能刷新。已经结案的，再试也存不上，要先重新打开。 */
function Problems({
  session,
  state: { failed, loadError, record },
}: {
  session: CaseSession;
  state: CaseState;
}) {
  if (failed.length > 0) {
    const what = failed.map((item) => item.what).join('、');
    const why = [...new Set(failed.map((item) => item.why))].join('；');
    const isClosed = record?.status === 'closed';
    return (
      <ErrorStrip
        title={`没存上：${what}。`}
        onRetry={isClosed ? session.reopen : session.retry}
        action={isClosed ? '重新打开' : undefined}
      >
        {why}
      </ErrorStrip>
    );
  }
  if (loadError)
    return (
      <ErrorStrip title="没能刷新，看到的是之前的内容。" onRetry={session.load}>
        {loadError}
      </ErrorStrip>
    );
  return null;
}

/** 撤销最近一步，并回到那一条，看得见退了什么。 */
function useUndo(caseId: string, session: CaseSession): () => void {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [search] = useSearchParams();

  return () => {
    const step = session.undo();
    if (!step) return;
    if (step.target.targetType === 'entity') {
      const place = routes.actions(caseId);
      if (!isAt(place, pathname)) navigate(place);
      return;
    }
    const message = session.store
      .getState()
      .view?.messages.find(({ id }) => id === step.target.targetId);
    const isHere = isAt(routes.work(caseId), pathname);
    const view = isHere && search.get('view') === 'list' ? 'list' : undefined;
    navigate(routes.work(caseId, { m: message?.n, view }), { replace: isHere });
  };
}

function openCaseOf(
  caseId: string,
  session: CaseSession,
  state: CaseState,
  undo: () => void,
): OpenCase | null {
  const { record, view, isSaving, canUndo, toast } = state;
  if (!record || !view) return null;
  const isDraft = caseId === DRAFT_ID;
  const isClosed = record.status === 'closed';
  const { judge, removeEntity, restoreEntity, close, reopen, rename, hideToast } = session;
  return {
    caseId,
    record,
    view,
    isDraft,
    isClosed,
    isSaving,
    canUndo,
    toast,
    lockedNote: isDraft ? DRAFT_NOTE : isClosed ? CLOSED_NOTE : null,
    judge,
    removeEntity,
    restoreEntity,
    close,
    reopen,
    rename,
    undo,
    hideToast,
  };
}

const loading = (
  <LoadingPage hasZone title="案件">
    正在打开案件…
  </LoadingPage>
);

function CaseFrame({ caseId }: { caseId: string }) {
  const session = useCaseSession(caseId);
  const state = useStore(session.store);
  const { pathname } = useLocation();
  const draft = useAnalysisStore((store) => store.draft);
  const undo = useUndo(caseId, session);
  useShortcuts({ z: state.canUndo ? undo : undefined });

  useEffect(() => session.load(), [session]);
  useOnReturn(session.load);
  useEffect(() => session.hideToast, [session, pathname]);
  useEffect(() => {
    const { openCase, forgetCase } = useAnalysisStore.getState();
    if (state.load === 'ready') openCase(caseId);
    if (state.load === 'missing') forgetCase(caseId);
  }, [caseId, state.load]);
  useEffect(() => {
    // 下载失败不要紧，点进去时会再下载一次
    Promise.all([ActionsPage.preload(), ReportPage.preload()]).catch(() => undefined);
  }, []);

  if (state.load === 'missing') {
    return (
      <EmptyPage
        title="没有这个案件"
        actions={
          <Link className="ui-btn ui-btn--fill" to={routes.cases}>
            看案件列表
          </Link>
        }
      >
        7 天没动过的会自动删，也可能是手动删的，或者不是在这个浏览器里建的。
      </EmptyPage>
    );
  }
  if (state.load === 'failed')
    return (
      <>
        <ErrorStrip title="案件没有读出来。" onRetry={session.load}>
          {state.loadError}
        </ErrorStrip>
        <EmptyPage
          title="案件"
          actions={
            <Link className="ui-btn" to={routes.cases}>
              看案件列表
            </Link>
          }
        />
      </>
    );
  const open = openCaseOf(caseId, session, state, undo);
  if (!open) return loading;

  return (
    <CaseContext.Provider value={open}>
      {open.isDraft && draft ? (
        <DraftStrip draft={draft} />
      ) : (
        <Problems session={session} state={state} />
      )}
      <Suspense fallback={loading}>
        <Outlet />
      </Suspense>
    </CaseContext.Provider>
  );
}

/** 一个案件的外框：读取、没存上的提示、撤销键。里面是研判、处置、报告三页，用 useCase() 拿内容。 */
function CasePage() {
  const { caseId = '' } = useParams();
  return <CaseFrame key={caseId} caseId={caseId} />;
}

export default CasePage;
