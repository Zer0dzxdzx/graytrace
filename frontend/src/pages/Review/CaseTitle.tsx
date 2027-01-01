/** 案件名。自动起的名字里带日期，窄屏换行时不把日期从连字符处拆开。 */
function CaseTitle({ title }: { title: string }) {
  return (
    <>
      {title.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) => (i % 2 === 1 ? <span key={i} className="wb-num">{part}</span> : part))}
    </>
  );
}

export default CaseTitle;
