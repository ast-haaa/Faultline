import { ArrowLeft, ArrowRight, Check, KeyRound, Terminal } from 'lucide-react'
import { useState } from 'react'
import type { AuthMe } from '../../types'
import { WorkspaceApiKeyManager } from '../settings/WorkspaceApiKeyManager'
import { FaultlineLogo } from '../ui/FaultlineLogo'

export function OnboardingFlow({
  authMe,
  onComplete,
}: {
  authMe: AuthMe
  onComplete: () => void
}) {
  const [step, setStep] = useState(0)
  const [sdk, setSdk] = useState<'python' | 'typescript'>('python')
  const workspace = authMe.workspace
  const steps = ['Welcome', 'Workspace', 'API key', 'Connect']

  const complete = () => {
    if (workspace)
      window.localStorage.setItem(`faultline.onboarding.${workspace.workspace_id}`, 'complete')
    onComplete()
  }

  return (
    <main className="grid min-h-dvh bg-canvas text-fg">
      <section className="mx-auto flex w-full max-w-3xl flex-col px-6 py-8 sm:px-10 sm:py-10">
        <header className="flex items-center justify-between">
          <FaultlineLogo size={21} showWordmark />
          <button type="button" onClick={complete} className="text-[13px] font-medium text-fg-muted transition-colors hover:text-fg">
            Skip setup
          </button>
        </header>

        <nav aria-label="Onboarding progress" className="mt-12 flex items-center gap-2">
          {steps.map((label, index) => (
            <div key={label} className="flex min-w-0 flex-1 items-center gap-2">
              <div className={`grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold ${index < step ? 'bg-fg text-accent-fg' : index === step ? 'border border-fg text-fg' : 'border border-line text-fg-subtle'}`}>
                {index < step ? <Check className="size-3.5" strokeWidth={2.2} /> : index + 1}
              </div>
              <span className={`hidden truncate text-[12.5px] sm:block ${index === step ? 'font-medium text-fg' : 'text-fg-subtle'}`}>{label}</span>
              {index < steps.length - 1 && <div className="h-px flex-1 bg-line" />}
            </div>
          ))}
        </nav>

        <div className="flex flex-1 items-center py-12">
          <div className="animate-fade-in w-full">
            {step === 0 && (
              <div className="max-w-xl">
                <div className="mb-6 grid size-11 place-items-center rounded-xl border border-line bg-surface">
                  <FaultlineLogo size={20} showWordmark={false} />
                </div>
                <h1 className="text-[38px] leading-[1.08] font-semibold tracking-tight">Welcome to Faultline</h1>
                <p className="mt-4 max-w-lg text-[16px] leading-relaxed text-fg-muted">
                  Your workspace is ready for traces, replay, evaluations, and runtime safety controls.
                </p>
              </div>
            )}

            {step === 1 && workspace && (
              <div className="max-w-xl">
                <h1 className="text-[32px] font-semibold tracking-tight">Confirm your workspace</h1>
                <p className="mt-2 text-[15px] text-fg-muted">This workspace will isolate traces and API keys.</p>
                <dl className="mt-8 divide-y divide-line border-y border-line">
                  <div className="flex items-center justify-between py-4">
                    <dt className="text-[13.5px] text-fg-subtle">Workspace</dt>
                    <dd className="text-[14.5px] font-medium text-fg">{workspace.name}</dd>
                  </div>
                  <div className="flex items-center justify-between py-4">
                    <dt className="text-[13.5px] text-fg-subtle">Slug</dt>
                    <dd className="font-mono text-[13.5px] text-fg">{workspace.slug}</dd>
                  </div>
                  <div className="flex items-center justify-between py-4">
                    <dt className="text-[13.5px] text-fg-subtle">Access</dt>
                    <dd className="text-[13.5px] text-fg">{workspace.is_personal ? 'Personal workspace' : 'Workspace'}</dd>
                  </div>
                </dl>
              </div>
            )}

            {step === 2 && workspace && (
              <div className="max-w-2xl">
                <h1 className="text-[32px] font-semibold tracking-tight">Generate an API key</h1>
                <p className="mt-2 text-[15px] text-fg-muted">Create a scoped key for an agent or application.</p>
                <div className="mt-7">
                  <WorkspaceApiKeyManager workspaceId={workspace.workspace_id} workspaceName={workspace.name} />
                </div>
              </div>
            )}

            {step === 3 && workspace && (
              <div className="max-w-2xl">
                <h1 className="text-[32px] font-semibold tracking-tight">Connect an agent</h1>
                <p className="mt-2 text-[15px] text-fg-muted">Choose an SDK. Then open the dashboard to verify real telemetry.</p>
                <div className="mt-7 flex gap-1 border-b border-line">
                  <button type="button" onClick={() => setSdk('python')} className={`h-10 border-b-2 px-3 text-[13.5px] font-medium ${sdk === 'python' ? 'border-fg text-fg' : 'border-transparent text-fg-muted'}`}>Python</button>
                  <button type="button" onClick={() => setSdk('typescript')} className={`h-10 border-b-2 px-3 text-[13.5px] font-medium ${sdk === 'typescript' ? 'border-fg text-fg' : 'border-transparent text-fg-muted'}`}>TypeScript</button>
                </div>
                <div className="mt-5 rounded-xl border border-line bg-surface p-5">
                  <div className="mb-3 flex items-center gap-2 text-[13.5px] font-medium text-fg">
                    <Terminal className="size-4" strokeWidth={1.7} />
                    {sdk === 'python' ? 'Python quickstart' : 'TypeScript quickstart'}
                  </div>
                  <pre className="overflow-x-auto font-mono text-[12.5px] leading-6 text-fg-muted">
                    {sdk === 'python'
                      ? `pip install -e ".[otlp]"

import faultline

faultline.init(
    endpoint="${window.location.origin}",
    api_key="<your-api-key>",
    service_name="my-ai-agent",
)

with faultline.trace("support", session_id="chat-42"):
    faultline.score("resolved", True)`
                      : `cd sdks/typescript && npm install && npm run build

import { init, trace } from "faultline-sdk"

init({
  endpoint: "${window.location.origin}",
  apiKey: "<your-api-key>",
  serviceName: "my-ai-agent",
})

await trace("support", { sessionId: "chat-42" }, async () => {})`}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-between border-t border-line pt-5">
          <button type="button" onClick={() => setStep(value => Math.max(0, value - 1))} disabled={step === 0} className="flex h-10 items-center gap-2 rounded-lg px-3 text-[13.5px] font-medium text-fg-muted disabled:opacity-30">
            <ArrowLeft className="size-4" />
            Back
          </button>
          {step < steps.length - 1 ? (
            <button type="button" onClick={() => setStep(value => value + 1)} className="flex h-10 items-center gap-2 rounded-lg bg-fg px-4 text-[13.5px] font-semibold text-accent-fg">
              Continue
              <ArrowRight className="size-4" />
            </button>
          ) : (
            <button type="button" onClick={complete} className="flex h-10 items-center gap-2 rounded-lg bg-fg px-4 text-[13.5px] font-semibold text-accent-fg">
              Open dashboard
              <KeyRound className="size-4" />
            </button>
          )}
        </footer>
      </section>
    </main>
  )
}
