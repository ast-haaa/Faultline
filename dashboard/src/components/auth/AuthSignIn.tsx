import { AlertCircle, ArrowRight, Github, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { getAuthConfig, getAuthMe, isUnauthorizedError } from '../../api'
import type { AuthConfig } from '../../types'
import { FaultlineLogo } from '../ui/FaultlineLogo'

const REASONS: Record<string, { title: string; description: string }> = {
  session_expired: {
    title: 'Your session has expired',
    description: 'Sign in again to continue in your workspace.',
  },
  oauth_denied: {
    title: 'GitHub authorization was canceled',
    description: 'No changes were made. Retry when you are ready.',
  },
  invalid_oauth_state: {
    title: 'Sign-in could not be completed',
    description: 'The OAuth request expired or was already used.',
  },
  oauth_misconfigured: {
    title: 'GitHub sign-in is unavailable',
    description: 'The deployment is missing OAuth configuration.',
  },
  oauth_exchange_failed: {
    title: 'GitHub sign-in failed',
    description: 'Faultline could not verify your GitHub account. Please retry.',
  },
}

interface SignInError {
  title: string
  description: string
}

function safeRedirectTarget(raw: string | null): string {
  const candidate = (raw ?? '').trim()
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.includes('\\') || /[\r\n\0]/.test(candidate)) {
    return '/dashboard'
  }
  return candidate
}

export function AuthSignIn() {
  const [config, setConfig] = useState<AuthConfig | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<SignInError | null>(null)
  const params = new URLSearchParams(window.location.search)
  const reason = params.get('reason')
  const failure = reason ? REASONS[reason] : null
  const redirectTarget = safeRedirectTarget(params.get('redirect_to'))

  const load = async () => {
    setLoading(true)
    setError(null)
    let nextConfig: AuthConfig
    try {
      nextConfig = await getAuthConfig()
      setConfig(nextConfig)
    } catch (caught) {
      setError({
        title: 'Authentication settings could not be loaded',
        description: caught instanceof Error ? caught.message : 'Could not load authentication settings.',
      })
      setLoading(false)
      return
    }

    if (!nextConfig.oauth_enabled) {
      window.location.replace(redirectTarget)
      return
    }

    try {
      const me = await getAuthMe()
      if (me.authenticated) {
        window.location.replace(redirectTarget)
        return
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : ''
      if (!isUnauthorizedError(message)) {
        setError({
          title: 'Could not verify your session',
          description: message || 'Unable to check current authentication status.',
        })
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const continueWithGitHub = () => {
    const loginBase = config?.github_login_url || '/auth/github/login'
    window.location.assign(`${loginBase}?redirect_to=${encodeURIComponent(redirectTarget)}`)
  }

  return (
    <main className="grid min-h-dvh bg-canvas text-fg lg:grid-cols-[minmax(0,1fr)_minmax(420px,520px)]">
      <section className="hidden items-end border-r border-line p-12 lg:flex">
        <div className="animate-fade-in max-w-md">
          <FaultlineLogo size={26} showWordmark />
          <p className="mt-5 text-[28px] leading-tight font-semibold tracking-tight">
            Observe, debug, and govern AI agents.
          </p>
        </div>
      </section>

      <section className="flex min-h-dvh items-center justify-center px-6 py-12">
        <div className="animate-fade-in w-full max-w-[380px]">
          <div className="mb-10 flex items-center gap-2 lg:hidden">
            <FaultlineLogo size={22} showWordmark />
          </div>
          <div className="mb-8">
            <h1 className="text-[30px] leading-tight font-semibold tracking-tight">Sign in to Faultline</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-fg-muted">
              Continue to your secure, workspace-scoped dashboard.
            </p>
          </div>

          {(failure || error) && (
            <div className="mb-5 flex gap-3 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[13.5px] text-danger-text">
              <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.7} />
              <div>
                <div className="font-medium">{error?.title ?? failure?.title}</div>
                <div className="mt-0.5 leading-relaxed opacity-85">
                  {error?.description ?? failure?.description}
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <button type="button" disabled className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-fg text-[14.5px] font-medium text-accent-fg opacity-70">
              <LoaderCircle className="size-4 animate-spin" strokeWidth={1.8} />
              Checking session
            </button>
          ) : error ? (
            <button type="button" onClick={() => void load()} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-line bg-surface text-[14.5px] font-medium text-fg transition-colors hover:bg-surface-2">
              Retry
              <ArrowRight className="size-4" strokeWidth={1.7} />
            </button>
          ) : (
            <button
              type="button"
              onClick={continueWithGitHub}
              disabled={!config?.oauth_enabled}
              className="flex h-12 w-full cursor-pointer items-center justify-center gap-2.5 rounded-lg bg-fg text-[14.5px] font-semibold text-accent-fg transition-all hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Github className="size-5" fill="currentColor" strokeWidth={1.4} />
              Continue with GitHub
            </button>
          )}

          <p className="mt-6 text-center text-[12.5px] text-fg-subtle">
            By continuing, you authorize Faultline to access your public GitHub profile.
          </p>
        </div>
      </section>
    </main>
  )
}
