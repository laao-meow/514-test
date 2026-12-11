import { readJson } from './storage'

/**
 * Optional AI marking with the user's own API keys (Claude, ChatGPT, Gemini).
 * Everything here is kept in this device's localStorage only: keys are never synced or sent anywhere
 * except to the company they belong to.
 */
export type Provider = 'claude' | 'openai' | 'gemini'
export type AiMode = 'off' | 'ask' | 'always'

export interface ProviderSettings {
  key: string
  model: string
  /** A free key (e.g. Gemini's free allowance): tried before paid ones when "free first" is on. */
  free: boolean
}

export interface AiSettings {
  mode: AiMode
  /** Pre-select the AI's mark (the user still taps Save). */
  autoFill: boolean
  freeFirst: boolean
  providers: Partial<Record<Provider, ProviderSettings>>
}

export const PROVIDERS: { id: Provider; name: string; defaultFree: boolean }[] = [
  { id: 'claude', name: 'Claude (Anthropic)', defaultFree: false },
  { id: 'openai', name: 'ChatGPT (OpenAI)', defaultFree: false },
  { id: 'gemini', name: 'Gemini (Google)', defaultFree: true },
]

const KEY = 'qb.ai'
const DEFAULTS: AiSettings = { mode: 'ask', autoFill: true, freeFirst: true, providers: {} }

export function loadAiSettings(): AiSettings {
  return { ...DEFAULTS, ...readJson<AiSettings>(KEY) }
}

export function saveAiSettings(settings: AiSettings) {
  localStorage.setItem(KEY, JSON.stringify(settings))
}

/** Providers with a key and model, in the order they'll be tried. */
export function readyProviders(settings: AiSettings): Provider[] {
  const ready = PROVIDERS.map((p) => p.id).filter((id) => settings.providers[id]?.key && settings.providers[id]?.model)
  if (!settings.freeFirst) return ready
  return [...ready.filter((id) => settings.providers[id]!.free), ...ready.filter((id) => !settings.providers[id]!.free)]
}

// ---------- Models ----------

/** The models this key can use, for the model picker. */
export async function listModels(provider: Provider, key: string): Promise<string[]> {
  if (provider === 'claude') {
    const client = await claudeClient(key)
    const ids: string[] = []
    for await (const model of client.models.list()) ids.push(model.id)
    return ids
  }
  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` } })
    if (!res.ok) throw new Error(await errorText(res))
    const body = (await res.json()) as { data: { id: string }[] }
    return body.data
      .map((m) => m.id)
      .filter((id) => /^(gpt-|o\d|chatgpt)/.test(id) && !/(audio|realtime|tts|transcribe|image|search|embedding|instruct)/.test(id))
      .sort()
      .reverse()
  }
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000', { headers: { 'x-goog-api-key': key } })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { models: { name: string; supportedGenerationMethods?: string[] }[] }
  return body.models
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /gemini/.test(m.name) && !/(tts|image|embedding)/.test(m.name))
    .map((m) => m.name.replace(/^models\//, ''))
}

// ---------- Marking ----------

export interface MarkRequest {
  /** The question with the student's writing on it. */
  work: Blob
  /** Mark scheme / answer pictures. */
  scheme: Blob[]
  /** Exam question: marks out of `marks`. Non official: correct (1) or incorrect (0). */
  exam: boolean
  marks: number
}

export interface MarkResult {
  score: number
  reason: string
  provider: Provider
  model: string
}

const SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer', description: 'Marks awarded' },
    reason: { type: 'string', description: 'One or two short sentences explaining the mark' },
  },
  required: ['score', 'reason'],
  additionalProperties: false,
}

function prompt(req: MarkRequest) {
  const task = req.exam
    ? `Award marks out of ${req.marks} strictly by the mark scheme: give each mark (M, A, B…) only where the scheme allows it, including method marks for a correct method even if the final answer is wrong. "score" is the total (0 to ${req.marks}).`
    : 'Only check the final answer: compare the student\'s final answer with the answer provided and ignore their working and method. "score" is 1 if the final answer matches (equivalent forms count, e.g. simplified or rearranged), otherwise 0. For a "show that" / proof question, where the answer is given, score 1 if they reached the given result.'
  return (
    "You are marking an A-level student's handwritten answer. Always mark against the mark scheme provided, never your own solution alone.\n" +
    "Image 1 is the question with the student's handwritten working written on it and below it. " +
    `The remaining image${req.scheme.length > 1 ? 's are' : ' is'} the official mark scheme / worked answer.\n` +
    `${task}\nIgnore printed text that is part of the question. If there is no real attempt, give 0. ` +
    'Reply with JSON only: {"score": <integer>, "reason": "<one or two short sentences for the student, naming the mark scheme points they earned or missed>"}.'
  )
}

/** Try each ready provider in order (free ones first if chosen); the first that answers wins. */
export async function markWithAi(settings: AiSettings, req: MarkRequest): Promise<MarkResult> {
  const order = readyProviders(settings)
  if (!order.length) throw new Error('Add an AI key and pick a model in Settings → AI marking first.')
  // The AI always marks against the mark scheme: without one there is nothing fair to mark against.
  if (!req.scheme.length) throw new Error('This question has no mark scheme, so it can’t be marked by AI.')
  const errors: string[] = []
  for (const provider of order) {
    const { key, model } = settings.providers[provider]!
    try {
      const raw = await callProvider(provider, key, model, req)
      const max = req.exam ? req.marks : 1
      const score = Math.max(0, Math.min(max, Math.round(Number(raw.score))))
      if (!Number.isFinite(score)) throw new Error('The AI gave an answer the app could not read.')
      return { score, reason: String(raw.reason ?? ''), provider, model }
    } catch (e) {
      errors.push(`${PROVIDERS.find((p) => p.id === provider)!.name}: ${(e as Error).message}`)
    }
  }
  throw new Error(errors.join('\n'))
}

async function callProvider(provider: Provider, key: string, model: string, req: MarkRequest) {
  const images = [req.work, ...req.scheme]
  const encoded = await Promise.all(images.map(async (b) => ({ type: b.type || 'image/jpeg', data: await base64(b) })))
  const text = prompt(req)
  if (provider === 'claude') return callClaude(key, model, text, encoded)
  if (provider === 'openai') return callOpenAi(key, model, text, encoded)
  return callGemini(key, model, text, encoded)
}

type Encoded = { type: string; data: string }
type Raw = { score: unknown; reason: unknown }

async function claudeClient(key: string) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // The key is the user's own, typed into this device's Settings: calling from the browser is intended.
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true })
}

async function callClaude(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = await claudeClient(key)
  try {
    return await claudeRequest(client, model, text, images)
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new Error('the key was not accepted')
    if (e instanceof Anthropic.RateLimitError) throw new Error('out of allowance or too many requests right now')
    if (e instanceof Anthropic.NotFoundError) throw new Error('that model is not available for this key')
    if (e instanceof Anthropic.APIError) throw new Error(`error ${e.status ?? ''} (${e.message})`)
    throw e
  }
}

async function claudeRequest(client: Awaited<ReturnType<typeof claudeClient>>, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const response = await client.messages.create({
    model,
    max_tokens: 16000,
    output_config: { format: { type: 'json_schema', schema: SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [
          ...images.map((img) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: img.type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif', data: img.data },
          })),
          { type: 'text' as const, text },
        ],
      },
    ],
  })
  if (response.stop_reason === 'refusal') throw new Error('Claude declined to mark this one.')
  const block = response.content.find((b) => b.type === 'text')
  return parse(block && block.type === 'text' ? block.text : '')
}

async function callOpenAi(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text },
            ...images.map((img) => ({ type: 'image_url', image_url: { url: `data:${img.type};base64,${img.data}` } })),
          ],
        },
      ],
      response_format: { type: 'json_schema', json_schema: { name: 'mark', strict: true, schema: SCHEMA } },
    }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { choices: { message: { content: string | null; refusal?: string | null } }[] }
  const message = body.choices[0]?.message
  if (message?.refusal) throw new Error('ChatGPT declined to mark this one.')
  return parse(message?.content ?? '')
}

async function callGemini(key: string, model: string, text: string, images: Encoded[]): Promise<Raw> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text }, ...images.map((img) => ({ inline_data: { mime_type: img.type, data: img.data } }))] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: { score: { type: 'INTEGER' }, reason: { type: 'STRING' } },
          required: ['score', 'reason'],
        },
      },
    }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] }
  return parse(body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '')
}

function parse(text: string): Raw {
  const json = /\{[\s\S]*\}/.exec(text)?.[0]
  if (!json) throw new Error('The AI gave an answer the app could not read.')
  return JSON.parse(json) as Raw
}

async function errorText(res: Response) {
  let detail = ''
  try {
    const body = await res.json()
    detail = body?.error?.message ?? ''
  } catch {
    // not JSON
  }
  const why =
    res.status === 401 || res.status === 403 ? 'the key was not accepted'
      : res.status === 429 ? 'out of free allowance or too many requests right now'
        : res.status === 404 ? 'that model is not available for this key'
          : `error ${res.status}`
  return detail ? `${why} (${detail})` : why
}

function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
