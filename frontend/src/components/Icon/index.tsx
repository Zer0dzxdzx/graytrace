import type { ReactNode } from 'react';

const PATHS = {
  plus: <path d="M10 3v14M3 10h14" />,
  minus: <path d="M3 10h14" />,
  file: <path d="M5 3h7l3 3v11H5zM12 3v3h3" />,
  tick: <path d="M3 10.5 7.5 15 17 5" />,
  cross: <path d="M4 4l12 12M16 4 4 16" />,
  right: <path d="M7.5 4l6 6-6 6" />,
  down: <path d="M10 3v10M5.5 9l4.5 4.5L14.5 9M3 17h14" />,
  find: (
    <>
      <circle cx="9" cy="9" r="5.5" />
      <path d="M13 13l4 4" />
    </>
  ),
  image: (
    <>
      <path d="M3 4h14v12H3zM3 14l4.5-4.500L11 13l2.5-2.500L17 14" />
      <circle cx="12.5" cy="7.5" r="1.2" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** 只是配图，旁边必须有文字，或者按钮上写 aria-label。 */
function Icon({ name }: { name: IconName }) {
  return (
    <svg className="ui-icon" viewBox="0 0 20 20" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

export default Icon;
