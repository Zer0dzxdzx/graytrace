import { Component, type ReactNode } from 'react';
import { Alert } from 'antd';

interface Props {
  children: ReactNode;
  fallbackTitle?: string;
}

interface State {
  error: Error | null;
}

class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <Alert
          type="error"
          message={this.props.fallbackTitle ?? '组件渲染失败'}
          description={this.state.error.message}
          showIcon
        />
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
