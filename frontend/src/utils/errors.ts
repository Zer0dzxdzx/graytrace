/** 出错时给人看的话；抛出来的不是 Error，就用备用的那句。 */
export function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}
