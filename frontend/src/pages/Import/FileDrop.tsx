import { useState, type ReactNode } from 'react';

interface FileDropProps {
  title: string;
  accept: string;
  disabled: boolean;
  loading?: boolean;
  onFile: (file: File) => void;
  children: ReactNode;
}

/** 点击选文件，或把文件拖进来。整块是文件输入框的 label，键盘和读屏用的是原生控件。 */
export default function FileDrop({ title, accept, disabled, loading = false, onFile, children }: FileDropProps) {
  const [dragging, setDragging] = useState(false);

  function pick(file: File | undefined) {
    if (file && !disabled) onFile(file);
  }

  return (
    <label
      className={`import-file${dragging ? ' import-file--over' : ''}${disabled ? ' import-file--off' : ''}`}
      aria-busy={loading}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(!disabled);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        pick(e.dataTransfer.files[0]);
      }}
    >
      <input
        type="file"
        className="visually-hidden"
        accept={accept}
        disabled={disabled}
        onChange={(e) => {
          pick(e.target.files?.[0]);
          // 清掉选择，同一个文件改过以后还能再选一次
          e.target.value = '';
        }}
      />
      <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="3.4" aria-hidden="true">
        <path d="M13 19V4M5.5 11 13 3.5l7.5 7.5M3 23.5h20" />
      </svg>
      <span>
        <strong role={loading ? 'status' : undefined}>{title}</strong>
        <span className="wb-only-wide">，或拖到这里</span>
        <small>{children}</small>
      </span>
    </label>
  );
}
