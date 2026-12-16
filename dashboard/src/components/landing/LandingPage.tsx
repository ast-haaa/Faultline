import { useEffect, useRef } from 'react'
import landingHtml from '../../../landing/index.html?raw'

interface LandingPageProps {
  onLaunchDashboard: () => void
}

declare global {
  interface Window {
    __faultlineLandingCleanup?: () => void
  }
}

export function LandingPage({ onLaunchDashboard }: LandingPageProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const launchRef = useRef(onLaunchDashboard)
  launchRef.current = onLaunchDashboard

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let active = true
    const authState = {
      oauthEnabled: false,
      authenticated: false,
      githubLoginUrl: '/auth/github/login?redirect_to=%2Fdashboard',
    }
    void (async () => {
      try {
        const res = await fetch('/auth/config', { credentials: 'include' })
        if (!res.ok || !active) return
        const cfg = await res.json() as { oauth_enabled?: boolean; github_login_url?: string | null }
        authState.oauthEnabled = Boolean(cfg.oauth_enabled)
        if (cfg.github_login_url) {
          authState.githubLoginUrl = `${cfg.github_login_url}?redirect_to=${encodeURIComponent('/dashboard')}`
        }
        if (authState.oauthEnabled) {
          const meRes = await fetch('/auth/me', { credentials: 'include' })
          if (meRes.ok && active) {
            const me = await meRes.json() as { authenticated?: boolean }
            authState.authenticated = Boolean(me.authenticated)
          }
        }
      } catch {
        // Local dev without auth endpoints continues into normal SPA launch.
      }
    })()

    const parser = new DOMParser()
    const doc = parser.parseFromString(landingHtml, 'text/html')

    const styleNodes: HTMLStyleElement[] = []
    doc.querySelectorAll('style').forEach((srcStyle) => {
      const styleEl = document.createElement('style')
      styleEl.setAttribute('data-faultline-landing', '1')
      styleEl.textContent = srcStyle.textContent
      document.head.appendChild(styleEl)
      styleNodes.push(styleEl)
    })

    const scripts: string[] = []
    doc.body.querySelectorAll('script').forEach((s) => {
      if (s.textContent) scripts.push(s.textContent)
      s.remove()
    })

    host.innerHTML = doc.body.innerHTML

    const handleClick = (event: MouseEvent) => {
      const rawTarget = event.target as HTMLElement | null
      const githubSignIn = rawTarget?.closest('[data-github-signin]')
      if (githubSignIn && authState.oauthEnabled) {
        event.preventDefault()
        if (authState.authenticated) {
          launchRef.current()
        } else {
          window.location.assign(authState.githubLoginUrl)
        }
        return
      }
      const target = rawTarget?.closest('[data-launch-dashboard]')
      if (target) {
        event.preventDefault()
        if (authState.oauthEnabled && !authState.authenticated) {
          window.location.assign(authState.githubLoginUrl)
          return
        }
        launchRef.current()
      }
    }
    host.addEventListener('click', handleClick)

    for (const code of scripts) {
      new Function(code)()
    }

    return () => {
      active = false
      host.removeEventListener('click', handleClick)
      try {
        window.__faultlineLandingCleanup?.()
      } catch {}
      delete window.__faultlineLandingCleanup
      styleNodes.forEach((el) => el.remove())
      host.innerHTML = ''
    }
  }, [])

  return <div ref={hostRef} />
}
