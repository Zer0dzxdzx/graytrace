import './style.css';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useCreateCase } from '../../case/useCreateCase';
import ErrorStrip from '../../components/ErrorStrip';
import PageTitle from '../../components/PageTitle';
import Running from '../../components/Running';
import { routes } from '../../routes';
import { messageOf } from '../../utils/errors';
import { openPicture, openSample, useShot } from '../Shot/shotStore';
import { SAMPLE_BATCH } from './batch';
import { addText, clearDraft, useDraftItems } from './draft';
import { readTextFile } from './readTextFile';
import RecentCases from './RecentCases';
import ShotBox from './ShotBox';
import TextBox from './TextBox';
import { useIncoming } from './useIncoming';

/** 刚放进来的文件没读成。图片的写在图片框里，别的写在文字框里 */
interface FileProblem {
  isPicture: boolean;
  text: string;
}

function StartPage({ isBusy, failed, start }: Omit<ReturnType<typeof useCreateCase>, 'running'>) {
  const navigate = useNavigate();
  const { items, isReady } = useDraftItems();
  const isUnfinished = useShot((state) => state.lines.length > 0);
  const [problem, setProblem] = useState<FileProblem | null>(null);

  const startSample = () => void start(SAMPLE_BATCH);
  async function startText() {
    if (await start({ items })) clearDraft();
  }
  const isSample = failed?.batch === SAMPLE_BATCH;

  async function openShot(open: () => Promise<void>) {
    setProblem(null);
    try {
      await open();
      navigate(routes.shot);
    } catch (error) {
      setProblem({ isPicture: true, text: messageOf(error, '这张图打不开，换一张试试') });
    }
  }

  function takeFile(file: File) {
    if (file.type.startsWith('image/')) return void openShot(() => openPicture(file));
    setProblem(null);
    readTextFile(file).catch((error: unknown) =>
      setProblem({ isPicture: false, text: messageOf(error, '这个文件读不出来') }),
    );
  }

  const isDragging = useIncoming({ onFile: takeFile, onText: addText });
  const count = SAMPLE_BATCH.items.length;

  return (
    <section className="ui-stage import-start">
      <PageTitle title="把可疑的聊天记录放进来" />
      <p className="ui-lead">
        先打码，再找出谁在引流（把人拉去别处）、引到哪里。每条结论都能点回原文。
      </p>
      {failed ? (
        <ErrorStrip
          title={isSample ? '样例没跑成。' : '分析没成功，放进来的内容还在。'}
          onRetry={isSample ? startSample : isReady ? () => void startText() : undefined}
          isRetrying={isBusy}
        >
          {failed.problem}
        </ErrorStrip>
      ) : null}
      <div className="import-ways">
        <TextBox
          fileProblem={problem?.isPicture === false ? problem.text : null}
          isBusy={isBusy}
          onFile={takeFile}
          onStart={() => void startText()}
        />
        <ShotBox
          isDragging={isDragging}
          problem={problem?.isPicture ? problem.text : null}
          isUnfinished={isUnfinished}
          onPick={takeFile}
          onSample={() => void openShot(openSample)}
        />
      </div>
      <div className="ui-strip import-go">
        <p>
          手上没有材料？先用样例走一遍。<small>样例是编的，没有真人真号。</small>
        </p>
        <button
          type="button"
          className="ui-btn ui-btn--fill"
          aria-busy={isBusy}
          onClick={startSample}
        >
          用 {count} 条样例走一遍
        </button>
      </div>
    </section>
  );
}

/** 导入：贴文字、放文件、放截图、用样例。分析时左边换成「正在分析」。 */
function ImportPage() {
  const { running, ...rest } = useCreateCase();
  const { start } = rest;
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const isDemo = query.get('demo') === '1';

  useEffect(() => {
    if (!isDemo) return;
    // 先把地址改掉：分析完再按返回，不会又跑一遍
    navigate(routes.import, { replace: true });
    void start(SAMPLE_BATCH);
    // 只在打开这个地址时跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDemo]);

  return (
    <div className="ui-desk">
      {running ? <Running {...running} /> : <StartPage {...rest} />}
      <RecentCases />
    </div>
  );
}

export default ImportPage;
