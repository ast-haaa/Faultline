import { KeyRound, Plus } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  createWorkspaceApiKey,
  listWorkspaceApiKeys,
  revokeWorkspaceApiKey,
} from '../../api'
import type { WorkspaceApiKey, WorkspaceApiKeyCreated } from '../../types'
import { formatRelative } from '../../utils/format'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { CopyableId } from '../ui/Code'
import { Input } from '../ui/Field'
import { ConfirmDialog } from '../ui/Overlay'

export function WorkspaceApiKeyManager({
  workspaceId,
  workspaceName,
  onCreated,
}: {
  workspaceId: string
  workspaceName?: string | null
  onCreated?: (created: WorkspaceApiKeyCreated) => void
}) {
  const [workspaceKeys, setWorkspaceKeys] = useState<WorkspaceApiKey[]>([])
  const [newKeyName, setNewKeyName] = useState('')
  const [creatingKey, setCreatingKey] = useState(false)
  const [createdKeySecret, setCreatedKeySecret] = useState<WorkspaceApiKeyCreated | null>(null)
  const [keyError, setKeyError] = useState('')
  const [revokeTarget, setRevokeTarget] = useState<WorkspaceApiKey | null>(null)

  const reloadWorkspaceKeys = useCallback(async () => {
    if (!workspaceId) {
      setWorkspaceKeys([])
      return
    }
    try {
      const rows = await listWorkspaceApiKeys(workspaceId)
      setWorkspaceKeys(rows)
      setKeyError('')
    } catch (caught) {
      setKeyError(caught instanceof Error ? caught.message : 'Failed to load workspace API keys')
    }
  }, [workspaceId])

  useEffect(() => {
    setCreatedKeySecret(null)
    void reloadWorkspaceKeys()
  }, [reloadWorkspaceKeys])

  const handleCreateWorkspaceKey = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!workspaceId || !newKeyName.trim())
      return
    setCreatingKey(true)
    setKeyError('')
    try {
      const created = await createWorkspaceApiKey(workspaceId, { name: newKeyName.trim() })
      setCreatedKeySecret(created)
      setNewKeyName('')
      onCreated?.(created)
      await reloadWorkspaceKeys()
    } catch (caught) {
      setKeyError(caught instanceof Error ? caught.message : 'Failed to create API key')
    } finally {
      setCreatingKey(false)
    }
  }

  const handleRevokeWorkspaceKey = async () => {
    if (!workspaceId || !revokeTarget)
      return
    const target = revokeTarget
    setRevokeTarget(null)
    try {
      await revokeWorkspaceApiKey(workspaceId, target.key_id)
      await reloadWorkspaceKeys()
    } catch (caught) {
      setKeyError(caught instanceof Error ? caught.message : 'Failed to revoke API key')
    }
  }

  return (
    <div className="space-y-4">
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke workspace API key?"
        description={revokeTarget ? `Agents using "${revokeTarget.name}" (${revokeTarget.key_prefix}...) will immediately fail authentication.` : ''}
        confirmLabel="Revoke key"
        confirmVariant="danger"
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleRevokeWorkspaceKey()}
      />

      <div className="flex items-start gap-2.5">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-fg-muted" />
        <div>
          <div className="text-[14.5px] font-medium text-fg">Workspace API Keys</div>
          <div className="mt-0.5 text-[13px] text-fg-muted">
            Scoped ingestion tokens for sending SDK or OTLP traces into {workspaceName || 'this workspace'}. Keys are hashed at rest and shown only once when created.
          </div>
        </div>
      </div>

      <form onSubmit={e => void handleCreateWorkspaceKey(e)} className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <Input
          type="text"
          aria-label="New API key name"
          placeholder="Key name (e.g. prod-agent)"
          value={newKeyName}
          onChange={event => setNewKeyName(event.target.value)}
          className="flex-1 text-[13px]"
        />
        <Button type="submit" variant="primary" size="sm" icon={<Plus />} disabled={creatingKey || !newKeyName.trim()}>
          {creatingKey ? 'Creating...' : 'Create key'}
        </Button>
      </form>

      {keyError && <div className="text-[12.5px] text-danger-text">{keyError}</div>}

      {createdKeySecret && (
        <div className="flex flex-col gap-2 rounded-lg border border-success/35 bg-success-soft p-3.5 text-[13px]">
          <div className="flex items-center justify-between gap-2 font-medium text-success-text">
            <span>Copy your new API key now — it will not be displayed again.</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => setCreatedKeySecret(null)}>Dismiss</Button>
          </div>
          <CopyableId value={createdKeySecret.api_key} full className="font-mono text-[12.5px] text-fg" />
        </div>
      )}

      {workspaceKeys.length > 0 ? (
        <div className="divide-y divide-line rounded-lg border border-line bg-surface-2/40">
          {workspaceKeys.map(item => (
            <div key={item.key_id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-[13px]">
              <div className="min-w-0">
                <div className="font-medium text-fg">{item.name}</div>
                <div className="font-mono text-[12px] text-fg-muted">
                  {item.key_prefix}•••••••• · {item.scopes.join(', ')}
                  {item.last_used_at ? ` · last used ${formatRelative(item.last_used_at)}` : ' · never used'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {item.is_active ? <Badge tone="success" dot>Active</Badge> : <Badge outline>Revoked</Badge>}
                {item.is_active && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setRevokeTarget(item)}>
                    Revoke
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[13px] text-fg-subtle">No workspace API keys created yet.</div>
      )}
    </div>
  )
}
