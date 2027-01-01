import type { Entity } from '../../../contracts/generated/types';

const SAME_ACCOUNT = '同一个账号在别的材料里再出现，多半是同一伙人在用。';

/** 哪几类内容再次出现时值得留意，说明为什么。 */
const SIGNALS: Partial<Record<Entity['type'], string>> = {
  account: SAME_ACCOUNT,
  contact: SAME_ACCOUNT,
  slang: '同样的说法在别的材料里再出现，可能是同一套话术。',
  link: '同一个链接在别的材料里再出现，可能是同一批投放。',
};

/** 只剩星号，或者前面只有「微信」「wx_」「https://」这类字样。对应 backend/agents/cluster_link.py 的 MASK_ONLY_RE */
const FULLY_MASKED = /^(https?:\/\/|微信号?|v信|vx|wx|qq号?|tg号?|telegram|账号|账户|用户名|登录名)?[\s:：_-]*\*+$/i;

/** 全打码的值认不出是不是同一个，不给提示。 */
export function getFeatureSignal({ type, valueMasked }: Entity): string | null {
  return FULLY_MASKED.test(valueMasked) ? null : SIGNALS[type] ?? null;
}
