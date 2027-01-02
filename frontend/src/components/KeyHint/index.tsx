/** 按钮上提示的快捷键。读屏不念，手机上不显示；按键本身由页面处理，按钮上另写 aria-keyshortcuts。 */
function KeyHint({ children }: { children: string }) {
  return (
    <kbd className="ui-key" aria-hidden="true">
      {children}
    </kbd>
  );
}

export default KeyHint;
