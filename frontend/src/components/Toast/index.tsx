import Icon from '../Icon';
import KeyHint from '../KeyHint';

interface ToastProps {
  /** 页面自己会念给读屏听，这里就不再念一遍 */
  isSilent?: boolean;
  /** 刚做了什么：「材料 3 已确认风险」 */
  text: string;
  action?: {
    label: string;
    onClick: () => void;
    /** 同样作用的按键，按键由页面处理 */
    keyHint?: string;
  };
}

/** 做完一步后的提示条。放在 Zone 的 toast 里，手机上贴着屏幕底边。 */
function Toast({ isSilent = false, text, action }: ToastProps) {
  return (
    <div className="ui-toast" role={isSilent ? undefined : 'status'}>
      <Icon name="tick" />
      <span>{text}</span>
      {action ? (
        <button type="button" onClick={action.onClick} aria-keyshortcuts={action.keyHint}>
          {action.label}
          {action.keyHint ? <KeyHint>{action.keyHint}</KeyHint> : null}
        </button>
      ) : null}
    </div>
  );
}

export default Toast;
