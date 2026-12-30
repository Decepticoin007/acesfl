import { Component, type ErrorInfo, type ReactNode } from 'react'

interface AppErrorBoundaryProps {
  children: ReactNode
}

interface AppErrorBoundaryState {
  hasError: boolean
  errorMessage: string | null
  componentStack: string | null
  repairing: boolean
  recoveryError: string | null
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
    componentStack: null,
    repairing: false,
    recoveryError: null,
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: `${error.name}: ${error.message}`,
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('AcesFL failed to render', error, info.componentStack)
    this.setState({ componentStack: info.componentStack })
    // F-OBS-01: expose render errors to a future reporter.
    try {
      window.dispatchEvent(
        new CustomEvent('acesfl:error', {
          detail: { message: error.message, stack: info.componentStack },
        })
      )
    } catch {
      // window unavailable (SSR/test); the console call above is enough
    }
  }

  private repairAndReload = async () => {
    this.setState({ repairing: true, recoveryError: null })
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i)
        if (key?.startsWith('acesfl_') || key?.startsWith('fpl_command_')) {
          localStorage.removeItem(key)
        }
      }

      if ('caches' in window) {
        const cacheNames = await window.caches.keys()
        await Promise.all(
          cacheNames
            .filter((name) => name.startsWith('acesfl'))
            .map((name) => window.caches.delete(name))
        )
      }

      if ('serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations()
        await Promise.all(registrations.map((registration) => registration.unregister()))
      }

      window.location.reload()
    } catch (error) {
      this.setState({
        repairing: false,
        recoveryError: error instanceof Error ? error.message : 'Could not reset saved app data.',
      })
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <main
        role="alert"
        className="min-h-screen bg-[#0D0A12] px-5 pt-[calc(env(safe-area-inset-top)+3rem)] pb-[calc(env(safe-area-inset-bottom)+3rem)] text-white flex items-center justify-center"
      >
        <section className="w-full max-w-md rounded-2xl border border-white/15 bg-white/5 p-6 text-center">
          <h1 className="text-xl font-extrabold">AcesFL couldn’t load</h1>
          <p className="mt-3 text-sm text-white/75">
            A page error stopped the app from rendering. You can retry, or reset AcesFL’s saved data
            and cached app files. Resetting removes your saved Team ID and preferences.
          </p>
          {(this.state.errorMessage || this.state.componentStack) && (
            <details className="mt-4 rounded-lg border border-white/15 p-3 text-left">
              <summary className="cursor-pointer text-sm font-semibold">Error details</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-[#FF8EAD]">
                {[this.state.errorMessage, this.state.componentStack].filter(Boolean).join('\n')}
              </pre>
            </details>
          )}
          {this.state.recoveryError && (
            <p className="mt-3 text-sm text-[#FF8EAD]" role="status">
              Reset failed: {this.state.recoveryError}
            </p>
          )}
          <div className="mt-5 flex flex-col gap-3">
            <button
              type="button"
              disabled={this.state.repairing}
              onClick={() => window.location.reload()}
              className="rounded-xl bg-[#00FF87] px-4 py-3 font-bold text-[#22002E] disabled:opacity-60"
            >
              Try loading again
            </button>
            <button
              type="button"
              disabled={this.state.repairing}
              onClick={() => void this.repairAndReload()}
              className="rounded-xl border border-white/25 px-4 py-3 font-bold disabled:opacity-60"
            >
              {this.state.repairing ? 'Resetting…' : 'Reset app data and reload'}
            </button>
          </div>
        </section>
      </main>
    )
  }
}
