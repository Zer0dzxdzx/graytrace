/** 超过这么多字算长的 */
const LONG = 100;

/** 短句只在标点处换行，读着顺。长的照常换行，不然右边参差不齐，还占地方。 */
export const wrapping = (text: string) => (text.length > LONG ? undefined : 'ui-phrases');
