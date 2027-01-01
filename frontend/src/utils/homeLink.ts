const KEY = 'graytrace:home';

/** 记住访客来自哪个语言的首页，从工作台点 logo 回去时语言不变。 */
export function rememberHome(url: string): void {
  try {
    sessionStorage.setItem(KEY, url);
  } catch {
    // 隐私模式下可能不可写，回默认首页即可
  }
}

export function homeUrl(): string {
  try {
    return sessionStorage.getItem(KEY) ?? '/';
  } catch {
    return '/';
  }
}
