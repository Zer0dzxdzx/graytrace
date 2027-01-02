interface FilterTabsProps<T extends string> {
  /** 读屏念的名字：「只看」 */
  label: string;
  tabs: Array<{ value: T; label: string; count: number }>;
  value: T;
  onChange: (value: T) => void;
}

/** 一排文字按钮，选中的下面有黑线：「全部 10  高危 1」 */
function FilterTabs<T extends string>({ label, tabs, value, onChange }: FilterTabsProps<T>) {
  return (
    <div className="work-tabs" role="group" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-pressed={tab.value === value}
          onClick={() => onChange(tab.value)}
        >
          {tab.label} {tab.count}
        </button>
      ))}
    </div>
  );
}

export default FilterTabs;
