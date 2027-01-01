import type { ThemeConfig } from 'antd';
import { COLORS as C } from '../constants/colors';

const FONT = "'Overpass', 'Overpass Fallback', 'GT Hei', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";

/** 输入类控件：2px 黑框，和按钮同高。 */
const field = {
  lineWidth: 2,
  activeBorderColor: C.blue,
  hoverBorderColor: C.ink,
  activeShadow: 'none',
};

/** 方角、粗黑框、没有阴影。主题变量管不到的细节在 workbench.css 末尾。 */
const antdTheme: ThemeConfig = {
  token: {
    fontFamily: FONT,
    colorPrimary: C.ink,
    colorPrimaryHover: C.ink,
    colorPrimaryActive: C.ink,
    colorInfo: C.ink,
    colorInfoBg: C.zone,
    colorInfoBorder: C.zone,
    colorSuccess: C.ink,
    colorSuccessBg: C.zone,
    colorSuccessBorder: C.zone,
    colorWarning: C.ink,
    colorWarningBg: C.paper,
    colorWarningBorder: C.ink,
    colorError: C.red,
    colorErrorHover: C.redDeep,
    colorErrorBg: C.paper,
    colorErrorBorder: C.red,
    colorLink: C.blue,
    colorLinkHover: C.blue,
    colorLinkActive: C.ink,
    colorTextBase: C.ink,
    colorText: C.ink,
    colorTextSecondary: C.mute,
    colorTextTertiary: C.mute,
    colorTextQuaternary: C.mute,
    colorTextDescription: C.mute,
    colorTextPlaceholder: C.mute,
    colorTextDisabled: C.mute,
    colorBorder: C.ink,
    colorBorderSecondary: C.rule,
    colorSplit: C.rule,
    colorFillAlter: C.zone,
    colorBgContainerDisabled: C.zone,
    borderRadius: 0,
    borderRadiusLG: 0,
    borderRadiusSM: 0,
    borderRadiusXS: 0,
    boxShadow: 'none',
    boxShadowSecondary: 'none',
    boxShadowTertiary: 'none',
    fontSize: 15,
    fontSizeSM: 13,
    fontSizeLG: 16,
    fontWeightStrong: 800,
    lineHeight: 1.6,
    controlHeight: 46,
    controlHeightSM: 34,
    controlHeightLG: 52,
    controlOutlineWidth: 0,
    controlItemBgActive: C.blueTint,
    controlItemBgActiveHover: C.blueTint,
    controlItemBgHover: C.zone,
    motionDurationFast: '0.15s',
    motionDurationMid: '0.18s',
    motionDurationSlow: '0.22s',
  },
  components: {
    Input: field,
    Select: { ...field, optionSelectedBg: C.ink, optionSelectedColor: C.paper },
    Checkbox: { lineWidth: 2, controlInteractiveSize: 20 },
    Drawer: { colorSplit: C.rule, footerPaddingBlock: 14, footerPaddingInline: 24 },
  },
};

export default antdTheme;
