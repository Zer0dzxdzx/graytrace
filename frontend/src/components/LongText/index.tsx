import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

interface LongTextProps {
  className?: string;
  children: ReactNode;
}

/** 太长的原话先露几行，点「看全文」再展开。露几行由样式里的 --lines 定，没超过就没有按钮。 */
function LongText({ className = '', children }: LongTextProps) {
  const text = useRef<HTMLParagraphElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [isCut, setCut] = useState(false);

  useLayoutEffect(() => {
    // 展开以后量不出原来有没有被截，保持原样，「收起」才一直在
    if (isOpen) return undefined;
    const element = text.current!;
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [isOpen, children]);

  return (
    <>
      <p ref={text} className={`ui-long${isOpen ? ' is-open' : ''} ${className}`.trim()}>
        {children}
      </p>
      {isCut ? (
        <button
          type="button"
          className="ui-more"
          aria-expanded={isOpen}
          onClick={() => setOpen(!isOpen)}
        >
          {isOpen ? '收起' : '看全文'}
        </button>
      ) : null}
    </>
  );
}

export default LongText;
