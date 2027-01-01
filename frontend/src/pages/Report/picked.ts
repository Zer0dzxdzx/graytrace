import type { ReactNode } from 'react';

/** 报告里可以点开原文的内容：一个处置对象、一章，或从别的页面跳过来看的实体。 */
export interface PickOwner {
  from: string;
  evidenceIds: string[];
  /** 要在原文里标出来的字。不写就标证据涉及的实体 */
  phrases?: string[];
  /** 原文下面的一行说明 */
  why: ReactNode;
}

export interface Picked extends PickOwner {
  /** 只看其中一条材料；不写就全部显示 */
  source?: string;
}
