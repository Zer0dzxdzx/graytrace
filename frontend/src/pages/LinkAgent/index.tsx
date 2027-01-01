import type { AnalysisRunResult } from '../../api/analyze';
import ErrorBoundary from '../../components/ErrorBoundary';
import List from '../../components/List';
import { Confidence } from '../../components/Marks';
import NoResult from '../../components/NoResult';
import PageHeader from '../../components/PageHeader';
import RelationGraph from '../../components/RelationGraph';
import { type EntityFacts } from '../../components/RelationGraph/model';
import { pickedId, usePick } from '../../components/RelationGraph/usePick';
import Section from '../../components/Section';
import SourceStrip from '../../components/SourceStrip';
import StepPager from '../../components/StepPager';
import { useAnalysisStore } from '../../store/analysisStore';
import RelationExplorer from './RelationExplorer';
import './style.css';

const TITLE = '关系绑定';
const SUBTITLE = '出自同一条材料的实体，按规则连成关系，不调大模型。';
/** 每种类型先列几个实体 */
const GROUP_LIMIT = 4;
const PREV = { to: '/clean', label: '合规清洗' };
const PAGER_LABEL = '关系绑定页操作';

// 顺序和内容对应 backend/agents/cluster_link.py
const STEPS = [
  { label: '规则关联', detail: '出自同一条材料的实体，按类型规则连线' },
  { label: '向量聚类', detail: '可选，默认不开，样例里没有用' },
  { label: '实体去重', detail: '类型和值都相同的合并成一个，整段脱敏的除外' },
];

function MethodSection() {
  return (
    <Section title="关系怎么来的" size="small" className="link-method">
      <ol className="wb-steps link-steps">
        {STEPS.map((step) => (
          <li key={step.label}>
            <strong>{step.label}</strong>
            <span>{step.detail}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function groupByType(entities: Iterable<EntityFacts>): Array<[label: string, members: EntityFacts[]]> {
  const groups = new Map<string, EntityFacts[]>();
  for (const facts of entities) {
    if (facts.entity) groups.set(facts.typeLabel, [...(groups.get(facts.typeLabel) ?? []), facts]);
  }
  for (const members of groups.values()) members.sort((a, b) => b.relations.length - a.relations.length || b.entity!.confidence - a.entity!.confidence);
  return [...groups].sort((a, b) => b[1].length - a[1].length);
}

function LinkAgent({ data }: { data: AnalysisRunResult }) {
  const { model, view, open, pick, clear, close } = usePick(data);
  const relationTypes = new Set(data.relations.map((relation) => relation.relationType)).size;

  return (
    <div className="wb-page wb-page--mix link">
      <div className="wb-page__main">
        <PageHeader
          title={TITLE}
          subtitle={SUBTITLE}
          figures={[
            { value: data.entities.length, label: '个实体' },
            { value: data.relations.length, label: '条关系' },
            { value: relationTypes, label: '种关系类型' },
          ]}
        />
        <ErrorBoundary fallbackTitle="图谱渲染失败">
          <RelationGraph model={model} view={view} onPick={pick} onClear={clear} />
        </ErrorBoundary>
        {view ? <SourceStrip quotes={view.quotes} why={view.why} open={open} onClose={close} empty="选中的内容没有可核对的原文。" /> : null}
        <RelationExplorer model={model} view={view} onPick={pick} />
      </div>

      <aside className="wb-page__side" aria-label="实体与绑定方法">
        <Section title="实体，按类型分组" extra={data.entities.length > 0 ? '置信度' : null} className="link-entities">
          {groupByType(model.entities.values()).map(([label, members]) => (
            <div key={label} className="link-group">
              <h3>{label} <small>{members.length}</small></h3>
              <List
                label={`${label}，${members.length} 个`}
                pickedKey={pickedId(view, 'entity')}
                onPick={(id) => pick('entity', id)}
                limit={GROUP_LIMIT}
                unit="个"
                items={members.map((facts) => ({
                  key: facts.id,
                  title: facts.name,
                  note: facts.relations.length > 0 ? `${facts.relations.length} 条关系` : '没有关系',
                  value: <Confidence value={facts.entity!.confidence} />,
                }))}
              />
            </div>
          ))}
          {data.entities.length === 0 ? <p className="wb-note">这批材料没有抽出实体。</p> : null}
        </Section>
        <MethodSection />
      </aside>
      <StepPager prev={PREV} next={{ to: '/dashboard', label: '分析看板' }} label={PAGER_LABEL} />
    </div>
  );
}

export default function LinkAgentPage() {
  const data = useAnalysisStore((s) => s.lastResult);
  if (data) return <LinkAgent data={data} />;

  return (
    <div className="wb-page">
      <div className="wb-page__main">
        <PageHeader title={TITLE} subtitle={SUBTITLE} />
        <div className="link-empty">
          <NoResult title="暂无实体与关系数据">
            运行一次分析后，这里画出实体之间的关系，每条关系都能看到原文。
          </NoResult>
        </div>
      </div>
      <aside className="wb-page__side" aria-label="绑定方法"><MethodSection /></aside>
      <StepPager prev={PREV} label={PAGER_LABEL} />
    </div>
  );
}
