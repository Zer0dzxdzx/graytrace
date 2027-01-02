import { useId, useState } from 'react';
import Icon from '../../components/Icon';
import { tidy } from '../../utils/tidy';
import { isDemo, originOf, type ItemGroup } from './sources';

const unique = (texts: string[]) => [...new Set(texts)];

/** 为什么可以收这一条：地址、依据、许可，照采集时记下的写。 */
function Basis({ group: { items, isBackup }, date }: { group: ItemGroup; date: string }) {
  const notes = items.map(({ collection }) => collection);
  const facts = [
    { name: '原文', texts: isBackup ? [items[0].content] : [] },
    { name: '地址', texts: notes.map(({ sourceUrlMasked }) => sourceUrlMasked) },
    { name: '依据', texts: unique(notes.map(({ complianceRef }) => complianceRef)) },
    { name: '许可', texts: unique(notes.map(({ licenseNote }) => licenseNote)) },
  ];
  return (
    <>
      {isDemo(date) ? <p>下面也是模拟的，不是真的授权记录。</p> : null}
      <dl>
        {facts
          .filter(({ texts }) => texts.length > 0)
          .map(({ name, texts }) => (
            <div key={name}>
              <dt>{name}</dt>
              {texts.map((text, i) => (
                <dd key={i}>{text}</dd>
              ))}
            </div>
          ))}
      </dl>
    </>
  );
}

interface ItemRowProps {
  n: number;
  date: string;
  group: ItemGroup;
}

/** 采到的一条，一模一样的合在一起。依据和许可收着，点开才看。 */
function ItemRow({ n, date, group }: ItemRowProps) {
  const [isOpen, setOpen] = useState(false);
  const basisId = useId();
  const { items, isBackup } = group;

  return (
    <li>
      <small>{n}</small>
      <div>
        <p>{isBackup ? '这次没取到内容，只记下了来源。' : tidy(items[0].content)}</p>
        {items.length > 1 ? <small>同样的有 {items.length} 条</small> : null}
        {isBackup ? <small>备用样本</small> : null}
      </div>
      <small>{originOf(date, items[0])}</small>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={basisId}
        aria-label={`第 ${n} 条的依据和许可`}
        onClick={() => setOpen(!isOpen)}
      >
        依据
        <Icon name="right" />
      </button>
      <div id={basisId} className="src-basis" hidden={!isOpen}>
        {isOpen ? <Basis group={group} date={date} /> : null}
      </div>
    </li>
  );
}

export default ItemRow;
