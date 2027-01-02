import { Component, type ReactNode } from 'react';

/** 工作台代码下载失败（断网，或发布新版后旧文件已不在）时，给出重试，而不是整页空白。 */
class LoadErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gt-boot" role="alert">
        <p>工作台没有打开，可能是网络断了，也可能刚发布了新版本。</p>
        <p>
          <button type="button" onClick={() => window.location.reload()}>
            重试
          </button>
          <a href="/">回首页</a>
        </p>
      </div>
    );
  }
}

export default LoadErrorBoundary;
