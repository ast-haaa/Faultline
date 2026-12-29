import { cn } from '../../lib/utils'

type BrandId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'groq'
  | 'mistral'
  | 'deepseek'
  | 'cohere'
  | 'meta'
  | 'xai'
  | 'bedrock'
  | 'azure'
  | 'ollama'
  | 'mcp'
  | 'pinecone'
  | 'chroma'
  | 'qdrant'
  | 'weaviate'
  | 'pgvector'
  | 'sqlite'
  | 'faiss'
  | 'otel'
  | 'langchain'
  | 'langgraph'
  | 'crewai'
  | 'pydantic'
  | 'huggingface'
  | 'perplexity'
  | 'together'

export function resolveBrand(hint?: string | null): BrandId | null {
  const value = (hint ?? '').toLowerCase().trim()
  if (!value || value === 'unknown' || value === 'mock' || value === 'local' || value === 'function')
    return null
  if (value.includes('anthropic') || value.includes('claude'))
    return 'anthropic'
  if (value.includes('openai') || /^(gpt-|o1|o3|o4|chatgpt|text-embedding|whisper|dall-e)/.test(value))
    return 'openai'
  if (value.includes('gemini') || value.includes('google') || value.includes('vertex'))
    return 'gemini'
  if (value.includes('groq'))
    return 'groq'
  if (value.includes('mistral') || value.includes('mixtral') || value.includes('codestral'))
    return 'mistral'
  if (value.includes('deepseek'))
    return 'deepseek'
  if (value.includes('cohere') || value.includes('command-r'))
    return 'cohere'
  if (value.includes('llama') || value.includes('meta'))
    return 'meta'
  if (value.includes('grok') || value.includes('xai'))
    return 'xai'
  if (value.includes('bedrock') || value.includes('aws'))
    return 'bedrock'
  if (value.includes('azure'))
    return 'azure'
  if (value.includes('ollama'))
    return 'ollama'
  if (value === 'mcp' || value.includes('modelcontextprotocol') || value.includes('mcp_'))
    return 'mcp'
  if (value.includes('pinecone'))
    return 'pinecone'
  if (value.includes('chroma'))
    return 'chroma'
  if (value.includes('qdrant'))
    return 'qdrant'
  if (value.includes('weaviate'))
    return 'weaviate'
  if (value.includes('pgvector') || value.includes('postgres'))
    return 'pgvector'
  if (value.includes('faiss'))
    return 'faiss'
  if (value.includes('sqlite'))
    return 'sqlite'
  if (value.includes('otel') || value.includes('opentelemetry'))
    return 'otel'
  if (value.includes('langgraph'))
    return 'langgraph'
  if (value.includes('langchain'))
    return 'langchain'
  if (value.includes('crewai'))
    return 'crewai'
  if (value.includes('pydantic'))
    return 'pydantic'
  if (value.includes('huggingface'))
    return 'huggingface'
  if (value.includes('perplexity') || value.includes('sonar'))
    return 'perplexity'
  if (value.includes('together'))
    return 'together'
  return null
}

export function BrandLogo({
  hint,
  className,
}: {
  hint?: string | null
  className?: string
}) {
  const brand = resolveBrand(hint)
  if (!brand)
    return null

  const base = cn('size-3.5 shrink-0', className)

  switch (brand) {
    case 'openai':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path
            d="M21.2 10.1a5.4 5.4 0 0 0-.47-4.43 5.48 5.48 0 0 0-5.9-2.63A5.48 5.48 0 0 0 10.7 1.2a5.48 5.48 0 0 0-5.23 3.8A5.48 5.48 0 0 0 1.8 7.66a5.48 5.48 0 0 0 .68 6.42 5.4 5.4 0 0 0 .47 4.43 5.48 5.48 0 0 0 5.9 2.63 5.48 5.48 0 0 0 4.13 1.84 5.48 5.48 0 0 0 5.23-3.8 5.48 5.48 0 0 0 3.67-2.66 5.48 5.48 0 0 0-.68-6.42Zm-8.22 11.46a4.06 4.06 0 0 1-2.61-.95l.13-.07 4.34-2.5a.7.7 0 0 0 .35-.61v-6.12l1.83 1.06a.06.06 0 0 1 .04.05v5.06a4.08 4.08 0 0 1-4.08 4.08Zm-8.77-3.75a4.06 4.06 0 0 1-.49-2.74l.13.08 4.34 2.5a.7.7 0 0 0 .71 0l5.3-3.06v2.11a.06.06 0 0 1-.02.05L9.79 19.3a4.08 4.08 0 0 1-5.58-1.49Zm-1.14-9.5a4.06 4.06 0 0 1 2.13-1.8v5.16a.7.7 0 0 0 .35.61l5.3 3.06-1.84 1.06a.06.06 0 0 1-.06 0L4.57 13.9a4.08 4.08 0 0 1-1.5-5.58Zm15.05 3.5-5.3-3.06 1.83-1.05a.06.06 0 0 1 .06 0l4.39 2.53a4.08 4.08 0 0 1-.63 7.36v-5.17a.7.7 0 0 0-.35-.61Zm1.83-2.75-.13-.08-4.34-2.51a.7.7 0 0 0-.71 0L10.4 9.53V7.42a.06.06 0 0 1 .03-.05l4.38-2.53a4.08 4.08 0 0 1 5.14 4.22Zm-11.49 3.78-1.84-1.06a.06.06 0 0 1-.03-.05V6.67a4.08 4.08 0 0 1 6.68-3.13l-.13.07-4.34 2.51a.7.7 0 0 0-.34.61v6.11Zm1-2.16L12 9.4l2.54 1.46v2.92L12 15.24l-2.54-1.46v-2.92Z"
            fill="#10A37F"
          />
        </svg>
      )
    case 'anthropic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M13.83 4h2.54l5.13 16h-2.54l-5.13-16ZM7.63 4h2.64l5.13 16h-2.54l-.98-3.22H6.01L5.04 20H2.5L7.63 4Zm-.89 10.48h4.42L8.95 7.3 6.74 14.48Z" fill="#D97757" />
        </svg>
      )
    case 'gemini':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 2c.4 5.2 4.8 9.6 10 10-5.2.4-9.6 4.8-10 10-.4-5.2-4.8-9.6-10-10 5.2-.4 9.6-4.8 10-10Z" fill="#4285F4" />
        </svg>
      )
    case 'groq':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#F55036" strokeWidth="2.4" />
          <path d="M12 12h6.5v3.5" stroke="#F55036" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'mistral':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <rect x="3" y="4" width="4" height="4" fill="#FA520F" />
          <rect x="17" y="4" width="4" height="4" fill="#FA520F" />
          <rect x="3" y="9" width="8" height="4" fill="#FF7000" />
          <rect x="13" y="9" width="8" height="4" fill="#FF7000" />
          <rect x="3" y="14" width="18" height="4" fill="#FF9A00" />
          <rect x="3" y="19" width="5" height="2.5" fill="#FFD100" />
          <rect x="16" y="19" width="5" height="2.5" fill="#FFD100" />
        </svg>
      )
    case 'deepseek':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M4 13c0-4.4 3.6-8 8-8 3.7 0 6.8 2.5 7.7 6-.9 4.6-4.7 8-9.2 8-3.9 0-6.5-2.5-6.5-6Z" stroke="#4D6BFE" strokeWidth="2" />
          <circle cx="10.5" cy="11.5" r="1.5" fill="#4D6BFE" />
        </svg>
      )
    case 'cohere':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="9.5" cy="8.5" r="4.5" fill="#39594D" />
          <circle cx="15.5" cy="15" r="4.5" fill="#D18EE2" />
        </svg>
      )
    case 'meta':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M4 15.5c0-3.5 2-7 4.2-7 1.8 0 3.1 2 3.8 3.5.7-1.5 2-3.5 3.8-3.5 2.2 0 4.2 3.5 4.2 7 0 1.8-1 3-2.5 3-1.4 0-2.6-1.2-4-3.8l-1.5-2.8-1.5 2.8C9.1 17.3 7.9 18.5 6.5 18.5 5 18.5 4 17.3 4 15.5Z" stroke="#0866FF" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )
    case 'xai':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="m5 5 14 14M19 5 5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      )
    case 'bedrock':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" stroke="#FF9900" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M12 12v9M4 7.5l8 4.5 8-4.5" stroke="#FF9900" strokeWidth="1.7" />
        </svg>
      )
    case 'azure':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M10.5 4 3.5 18h5l2-4.2L15 20h5.5L13.2 4h-2.7Z" fill="#0078D4" />
        </svg>
      )
    case 'ollama':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <rect x="6" y="7" width="12" height="12" rx="5" stroke="currentColor" strokeWidth="1.9" />
          <circle cx="9.8" cy="12" r="1.1" fill="currentColor" />
          <circle cx="14.2" cy="12" r="1.1" fill="currentColor" />
          <path d="M8.5 7 7.5 3.5M15.5 7l1-3.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      )
    case 'mcp':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M5 12.5 11.5 6a3.5 3.5 0 0 1 5 5L10 17.5a2 2 0 0 1-2.8-2.8l6-6" stroke="#22D3EE" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="m14 10 4 4" stroke="#22D3EE" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )
    case 'pinecone':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 3 5 11h4l-3 5h5v5h2v-5h5l-3-5h4L12 3Z" stroke="#18B899" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      )
    case 'chroma':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="9" cy="12" r="4.5" stroke="#FF6B2C" strokeWidth="2" />
          <circle cx="15" cy="12" r="4.5" stroke="#FBBF24" strokeWidth="2" />
        </svg>
      )
    case 'qdrant':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 3 19.5 7.5v9L12 21 4.5 16.5v-9L12 3Z" stroke="#DC244C" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="m14.5 14.5 3 3" stroke="#DC244C" strokeWidth="2" strokeLinecap="round" />
        </svg>
      )
    case 'weaviate':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="m3 8 4 9 5-7 5 7 4-9" stroke="#61BD73" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'pgvector':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <ellipse cx="12" cy="6.5" rx="7" ry="3" stroke="#336791" strokeWidth="2" />
          <path d="M5 6.5v11c0 1.66 3.13 3 7 3s7-1.34 7-3v-11" stroke="#336791" strokeWidth="2" />
          <path d="M5 12c0 1.66 3.13 3 7 3s7-1.34 7-3" stroke="#336791" strokeWidth="1.7" />
        </svg>
      )
    case 'sqlite':
    case 'faiss':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <ellipse cx="12" cy="6.5" rx="7" ry="2.8" stroke="#60A5FA" strokeWidth="1.8" />
          <path d="M5 6.5v11c0 1.55 3.13 2.8 7 2.8s7-1.25 7-2.8v-11" stroke="#60A5FA" strokeWidth="1.8" />
        </svg>
      )
    case 'otel':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M5 15 15 5l4 4L9 19l-4-4Z" stroke="#F5A800" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="6.5" cy="17.5" r="2.2" fill="#425CC7" />
        </svg>
      )
    case 'langchain':
    case 'langgraph':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="7" cy="12" r="3" stroke="#1C3C3C" strokeWidth="2" />
          <circle cx="17" cy="7" r="3" stroke="#2EB88A" strokeWidth="2" />
          <circle cx="17" cy="17" r="3" stroke="#2EB88A" strokeWidth="2" />
          <path d="M9.6 10.7 14.3 8.2M9.6 13.3l4.7 2.5" stroke="#2EB88A" strokeWidth="1.8" />
        </svg>
      )
    case 'crewai':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 4 4 8v6c0 4 3.5 6.5 8 7.5 4.5-1 8-3.5 8-7.5V8l-8-4Z" stroke="#FF5A50" strokeWidth="1.9" strokeLinejoin="round" />
        </svg>
      )
    case 'pydantic':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M6 19V5l6-2 6 2v9l-6 2-6-2" stroke="#E92063" strokeWidth="1.9" strokeLinejoin="round" />
        </svg>
      )
    case 'huggingface':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="12" cy="12" r="8" stroke="#FFD21E" strokeWidth="1.9" />
          <circle cx="9.2" cy="10.5" r="1.1" fill="#FFD21E" />
          <circle cx="14.8" cy="10.5" r="1.1" fill="#FFD21E" />
          <path d="M9 14.5c.8 1.2 2 1.8 3 1.8s2.2-.6 3-1.8" stroke="#FFD21E" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      )
    case 'perplexity':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <path d="M12 3v18M5 8l7 4 7-4M5 16l7-4 7 4" stroke="#22B8CD" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )
    case 'together':
      return (
        <svg viewBox="0 0 24 24" fill="none" className={base} aria-hidden="true">
          <circle cx="9" cy="12" r="4.5" stroke="#0F6FFF" strokeWidth="1.9" />
          <circle cx="15" cy="12" r="4.5" stroke="#38BDF8" strokeWidth="1.9" />
        </svg>
      )
  }
}
