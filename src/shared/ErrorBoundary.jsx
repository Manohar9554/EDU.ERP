import { Component } from 'react';
import Icon from './icons';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      message: error?.message || 'Unexpected error while rendering this module.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="max-w-lg mx-auto my-12 px-4">
          <div
            role="alert"
            className="p-8 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-center grid justify-items-center gap-3"
          >
            <span className="w-11 h-11 rounded-full bg-[var(--bad-bg)] text-[var(--bad-fg)] grid place-items-center">
              <Icon name="warn" size={20} />
            </span>
            <h2 className="font-display text-2xl font-medium text-[var(--ink-primary)] m-0">
              Couldn&apos;t open this module
            </h2>
            <p className="text-[14px] text-[var(--ink-secondary)] m-0 max-w-sm">
              {this.state.message}
            </p>
            <div className="flex flex-wrap gap-3 mt-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="min-h-[44px] px-5 rounded-lg bg-[var(--accent)] text-[var(--accent-on)] text-[14px] font-semibold border-0 cursor-pointer hover:bg-[var(--accent-hover)] transition-colors"
              >
                Try again
              </button>
              {this.props.onBack && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState({ hasError: false, message: '' });
                    this.props.onBack();
                  }}
                  className="min-h-[44px] px-5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--ink-primary)] text-[14px] font-semibold cursor-pointer hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  Back to Hub
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
