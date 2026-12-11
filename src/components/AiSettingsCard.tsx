import { useState } from 'react'
import { PROVIDERS, listModels, loadAiSettings, readyProviders, saveAiSettings, type AiSettings, type Provider, type ProviderSettings } from '../lib/aiMarking'
import { Segmented } from './Segmented'
import { Switch } from './Switch'

const HOW_TO: Record<Provider, { url: string; steps: string[] }> = {
  claude: {
    url: 'https://console.anthropic.com/settings/keys',
    steps: [
      'Go to console.anthropic.com and sign in (this is separate from your claude.ai account; Pro/Max plans do not include it).',
      'Settings → Billing: add a payment method and buy a few pounds of credit.',
      'Settings → API keys → Create key. Copy it (it starts sk-ant-).',
      'Paste it below, tap "Load models" and pick one.',
    ],
  },
  openai: {
    url: 'https://platform.openai.com/api-keys',
    steps: [
      'Go to platform.openai.com and sign in (separate from a ChatGPT Plus subscription).',
      'Settings → Billing: add a payment method and some credit.',
      'API keys → Create new secret key. Copy it (it starts sk-).',
      'Paste it below, tap "Load models" and pick one with vision (e.g. a gpt-… model).',
    ],
  },
  gemini: {
    url: 'https://aistudio.google.com/app/apikey',
    steps: [
      'Go to aistudio.google.com and sign in with your Google account.',
      'Tap "Get API key" → Create API key. Copy it. No card needed for the free allowance.',
      'Paste it below, tap "Load models" and pick a Gemini model (a "flash" one is fast and free).',
    ],
  },
}

/** Settings → AI marking: mode, auto-fill, free-first, and a key + model per company. Saved on this device only. */
export function AiSettingsCard() {
  const [settings, setSettings] = useState<AiSettings>(loadAiSettings)
  const update = (changes: Partial<AiSettings>) => {
    const next = { ...settings, ...changes }
    saveAiSettings(next)
    setSettings(next)
  }
  const updateProvider = (id: Provider, changes: Partial<ProviderSettings>) => {
    const defaultFree = PROVIDERS.find((p) => p.id === id)!.defaultFree
    const current = settings.providers[id] ?? { key: '', model: '', free: defaultFree }
    update({ providers: { ...settings.providers, [id]: { ...current, ...changes } } })
  }
  const ready = readyProviders(settings)

  return (
    <div className="card stack tight">
      <h2>AI marking</h2>
      <p className="muted small">
        Optional. After "Show answer", an AI can look at your ✏️ writing, the question and the mark scheme and suggest a mark.
        Keys are saved on this device only and are sent only to the company they belong to.
      </p>
      <Segmented
        label="Mark with AI"
        value={settings.mode}
        onChange={(mode) => update({ mode })}
        options={[{ id: 'off', label: 'Off' }, { id: 'ask', label: 'Ask each time' }, { id: 'always', label: 'Always' }]}
      />
      <p className="muted small">
        {settings.mode === 'off' ? 'No AI button in Practice.'
          : settings.mode === 'ask' ? 'A "Mark with AI" button appears after "Show answer".'
            : 'Marks automatically as soon as you tap "Show answer" (when you have written something).'}
      </p>
      {settings.mode !== 'off' && (
        <>
          <Switch label="Fill in the AI's mark for me" checked={settings.autoFill} onChange={(autoFill) => update({ autoFill })} />
          <p className="muted small">{settings.autoFill ? "The AI's mark is selected for you; you can change it before tapping Save." : 'The AI only shows its suggestion; you pick the mark yourself.'}</p>
          <Switch label="Use free keys first" checked={settings.freeFirst} onChange={(freeFirst) => update({ freeFirst })} />
          <p className="muted small">
            {settings.freeFirst ? 'Keys marked "free" are tried first; a paid one is only used if the free ones fail (e.g. the free allowance has run out).' : 'Keys are tried in the order below.'}
            {ready.length > 0 && ` Order now: ${ready.map((id) => PROVIDERS.find((p) => p.id === id)!.name).join(' → ')}.`}
          </p>
          {PROVIDERS.map((p) => (
            <ProviderBox key={p.id} id={p.id} name={p.name} value={settings.providers[p.id]} defaultFree={p.defaultFree} onChange={(c) => updateProvider(p.id, c)} />
          ))}
        </>
      )}
    </div>
  )
}

function ProviderBox({ id, name, value, defaultFree, onChange }: {
  id: Provider
  name: string
  value?: ProviderSettings
  defaultFree: boolean
  onChange: (changes: Partial<ProviderSettings>) => void
}) {
  const [models, setModels] = useState<string[]>([])
  const [status, setStatus] = useState<string>()
  const key = value?.key ?? ''
  const model = value?.model ?? ''
  const load = async () => {
    setStatus('Loading models…')
    try {
      const list = await listModels(id, key.trim())
      setModels(list)
      setStatus(list.length ? undefined : 'This key works but has no suitable models.')
      if (!model && list[0]) onChange({ model: list[0] })
    } catch (e) {
      setStatus(`Couldn't load models: ${(e as Error).message}`)
    }
  }
  const options = model && !models.includes(model) ? [model, ...models] : models
  return (
    <details className="ai-provider" open={!!key}>
      <summary>
        {name} {key && model ? <span className="exam-badge">On · {model}</span> : <span className="muted small">not set up</span>}
      </summary>
      <div className="stack tight">
        <details>
          <summary className="small">How do I get a key?</summary>
          <ol className="small">{HOW_TO[id].steps.map((s) => <li key={s}>{s}</li>)}</ol>
          <a className="small" href={HOW_TO[id].url} target="_blank" rel="noreferrer">Open the key page ↗</a>
        </details>
        <label>
          <span>API key</span>
          <input type="password" autoComplete="off" value={key} placeholder="Paste your key" onChange={(e) => onChange({ key: e.target.value.trim() })} />
        </label>
        <div className="row-buttons">
          <button className="small" disabled={!key} onClick={load}>Load models</button>
          {key && <button className="small ghost danger" onClick={() => { onChange({ key: '', model: '' }); setModels([]) }}>Remove key</button>}
        </div>
        {options.length > 0 && (
          <label>
            <span>Model</span>
            <select value={model} onChange={(e) => onChange({ model: e.target.value })}>
              {options.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
        )}
        <Switch label="This key is free (e.g. a free allowance)" checked={value?.free ?? defaultFree} onChange={(free) => onChange({ free })} />
        {status && <p className="muted small">{status}</p>}
      </div>
    </details>
  )
}
