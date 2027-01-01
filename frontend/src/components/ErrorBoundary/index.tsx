import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  error: Error | null;
}

/** 页面里某一块渲染失败时，只在原位置说明并给出重试，不影响其余内容。 */
class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="wb-alert wb-alert--red" role="alert">
        <strong>{this.props.fallbackTitle ?? '组件渲染失败'}</strong>
        <p>{this.state.error.message}</p>
        <button type="button" className="wb-btn" onClick={() => this.setState({ error: null })}>重试</button>
      </div>
    );
  }
}

export default ErrorBoundary;
