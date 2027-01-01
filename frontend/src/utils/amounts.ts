/** 金额的数字和单位不拆到两行。只在显示时换成不换行的空格，数据里还是普通空格。 */
export function keepAmounts(text: string): string {
  return text.replace(/(\d) +(?=万|元|块|人民币|RMB)/gi, '$1\u00a0');
}
