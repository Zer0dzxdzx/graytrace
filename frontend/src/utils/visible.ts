/** 表情前后的连接符要留着（👨‍👩‍👧），别处的是用来躲识别的 */
const EMOJI = '\\ufe0f\\u2190-\\u2bff\\u{1f000}-\\u{1faff}';

/** 看不见的字符，和 backend/core/safety.py 的 visible_text 一样 */
const INVISIBLE = new RegExp(
  [
    '[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f\\u00ad\\u061c\\u115f\\u1160' +
      '\\u200b\\u200c\\u200e\\u200f\\u202a-\\u202e\\u2060-\\u206f\\u3164\\ufeff\\uffa0\\ufff9-\\ufffb' +
      '\\u{e0000}-\\u{e007f}]',
    '\\u034f',
    '[\\u180b-\\u180e]',
    `(?<![${EMOJI}])\\u200d`,
    `\\u200d(?![${EMOJI}])`,
    '(?<=[A-Za-z0-9_])[\\ufe00-\\ufe0f](?!\\u20e3)',
  ].join('|'),
  'gu',
);

/** 去掉看不见的字符。打码前后端先做这一步，这里照做，原话才对得上打码后的。 */
export function visibleText(text: string): string {
  return text.replace(INVISIBLE, '');
}
