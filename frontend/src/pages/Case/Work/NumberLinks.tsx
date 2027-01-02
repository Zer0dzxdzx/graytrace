interface NumberLinksProps {
  numbers: number[];
  /** 现在选中的那条 */
  selected?: number;
  onPick: (n: number) => void;
}

/** 一句话里的材料编号：5、6，点了就选中那条。顿号跟着前一个编号，不会跑到下一行开头。 */
function NumberLinks({ numbers, selected, onPick }: NumberLinksProps) {
  return (
    <>
      {numbers.map((n, i) => (
        <span key={n} className="work-number">
          <button
            type="button"
            className="ui-num"
            aria-label={`材料 ${n}`}
            aria-current={n === selected || undefined}
            onClick={() => onPick(n)}
          >
            {n}
          </button>
          {i < numbers.length - 1 ? <span>、</span> : null}
        </span>
      ))}
    </>
  );
}

export default NumberLinks;
