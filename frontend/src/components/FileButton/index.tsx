import { useRef, type ReactNode } from 'react';

interface FileButtonProps {
  /** 比如 image/* */
  accept: string;
  className: string;
  onPick: (file: File) => void;
  children: ReactNode;
}

/** 点了就选文件的按钮。 */
function FileButton({ accept, className, onPick, children }: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={({ target }) => {
          const file = target.files?.[0];
          // 清掉才能再选同一个文件
          target.value = '';
          if (file) onPick(file);
        }}
      />
    </>
  );
}

export default FileButton;
