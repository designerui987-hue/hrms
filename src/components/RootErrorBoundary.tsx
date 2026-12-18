import React from 'react';
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react';

interface RootErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export function StartupConfigurationErrorScreen({
  message,
  onReload,
}: {
  message: string;
  onReload?: () => void;
}) {
  const handleReload = onReload ?? (() => window.location.reload());

  return (
    <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
      <div className="max-w-[560px] w-full bg-white border border-[#e6e7ea] p-8 space-y-5">
        <div className="flex items-start gap-3">
          <ShieldAlert className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
          <div>
            <div className="text-[11px] uppercase tracking-[0.06em] text-[#dc2626] font-medium">
              Startup Configuration Required
            </div>
            <h1 className="text-[19px] font-medium text-[#14161c] m-0 mt-1">
              Unable to Initialize VetanOS
            </h1>
            <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-2 leading-relaxed">{message}</p>
          </div>
        </div>

        <div className="border border-[#e6e7ea] bg-[#fafbfc] p-4 space-y-2 text-[12.5px] text-[#14161c]">
          <div className="font-medium">Common causes:</div>
          <ul className="m-0 pl-4 space-y-1 text-[#7b7f8a]">
            <li>
              Missing <code>VITE_SUPABASE_URL</code> or <code>VITE_SUPABASE_PUBLISHABLE_KEY</code>{' '}
              in your local environment file.
            </li>
            <li>
              Local development targeting the production project was blocked by the safety guard
              (configure a gitignored <code>.env.local</code> for staging instead).
            </li>
            <li>Supabase client initialization or session restoration failed.</li>
          </ul>
        </div>

        <button
          type="button"
          onClick={handleReload}
          className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer transition-colors"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Reload VetanOS</span>
        </button>
      </div>
    </div>
  );
}

export class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  RootErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#bdbdbd] p-[6px] flex items-center justify-center">
          <div className="max-w-[520px] w-full bg-white border border-[#e6e7ea] p-8 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#dc2626] shrink-0 mt-0.5" />
              <div>
                <h1 className="text-[18px] font-medium text-[#14161c] m-0">
                  Workspace Recovery Required
                </h1>
                <p className="text-[13.5px] text-[#7b7f8a] m-0 mt-1.5 leading-relaxed">
                  {this.state.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-[40px] px-4 bg-[#2b8bf2] hover:bg-[#1f78dc] text-white text-[13.5px] font-medium cursor-pointer transition-colors"
            >
              Reload VetanOS
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
