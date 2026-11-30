import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { db } from '../../db/database';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Непредвиденная ошибка интерфейса',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error, info);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetDb = async () => {
    try {
      await db.delete();
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-bg-base p-4 text-text-primary">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-rose-500/35 bg-surface p-5 shadow-xl">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-base font-semibold text-text-primary">
                  Произошла ошибка
                </h1>
                <p className="text-xs text-text-muted">
                  Тренировочный план 2.0 столкнулся со сбоем
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border-muted bg-bg-elevated p-3 font-mono text-xs text-rose-300 break-words">
              {this.state.message}
            </div>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-btn-primary-bg text-sm font-semibold text-btn-primary-text"
              >
                <RotateCcw className="h-4 w-4" />
                Перезагрузить приложение
              </button>
              <button
                type="button"
                onClick={this.handleResetDb}
                className="min-h-[44px] w-full rounded-xl border border-rose-500/30 bg-rose-500/10 text-xs font-medium text-rose-300"
              >
                Сбросить повреждённую локальную БД
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
