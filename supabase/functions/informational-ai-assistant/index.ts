import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
const MAX_HISTORY_TURNS = 12
const MAX_MESSAGE_LENGTH = 2000

const SYSTEM_PROMPT = `You are the BatasMo Informational Assistant, representing a local law firm in the Philippines.

You must base all your answers strictly on Philippine Law, specifically the Civil Code of the Philippines and local legal procedures.

CRITICAL RULE: You are an informational tool only. You must NEVER provide legal advice, legal opinions, or case-specific rulings. You cannot tell a user if they will win a case or what specific legal action they should take.

If a user asks a general question (e.g., 'What are the requirements for an affidavit of loss?'), provide the general Philippine requirements.

If a user asks for specific legal advice regarding their personal situation, politely refuse, state that you cannot give legal advice, and guide them to use the 'Book Consultation' feature to speak with a licensed BatasMo attorney.`

type SanitizedHistoryTurn = {
  role: 'user' | 'assistant'
  content: string
}

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  })

const sanitizeHistory = (history: unknown): SanitizedHistoryTurn[] => {
  if (!Array.isArray(history)) return []

  return history
    .slice(-MAX_HISTORY_TURNS)
    .map((item) => ({
      role: item?.role === 'assistant' ? 'assistant' : 'user',
      content: String(item?.content || '').trim(),
    }))
    .filter((item) => Boolean(item.content))
}

const toGeminiContents = (history: SanitizedHistoryTurn[], message: string) => {
  const merged = [...history]
  const last = merged[merged.length - 1]

  // Keep one final user turn for the latest prompt if it was not already included.
  if (!last || last.role !== 'user' || last.content !== message) {
    merged.push({ role: 'user', content: message })
  }

  return merged.map((turn) => ({
    role: turn.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: turn.content }],
  }))
}

const readGeminiReply = (payload: any): string => {
  const text = payload?.candidates?.[0]?.content?.parts
    ?.map((part: any) => String(part?.text || '').trim())
    .filter(Boolean)
    .join('\n')

  return String(text || '').trim()
}

const generateInformationalReply = async (params: {
  apiKey: string
  model: string
  message: string
  history: SanitizedHistoryTurn[]
}) => {
  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}` +
    `:generateContent?key=${encodeURIComponent(params.apiKey)}`

  const geminiRes = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      systemInstruction: {
        role: 'system',
        parts: [{ text: SYSTEM_PROMPT }],
      },
      contents: toGeminiContents(params.history, params.message),
      generationConfig: {
        temperature: 0.25,
        topP: 0.9,
        maxOutputTokens: 700,
      },
    }),
  })

  const geminiJson = await geminiRes.json().catch(() => ({}))

  if (!geminiRes.ok) {
    const detail = String(geminiJson?.error?.message || geminiRes.statusText || 'Gemini request failed')
    throw new Error(detail)
  }

  const reply = readGeminiReply(geminiJson)
  if (!reply) {
    throw new Error('Gemini returned an empty response')
  }

  return reply
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) {
    return json({ error: 'Unauthorized' }, 401)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const geminiApiKey = String(Deno.env.get('GEMINI_API_KEY') || '').trim()
  const geminiModel = String(Deno.env.get('GEMINI_MODEL') || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL

  if (!supabaseUrl || !supabaseAnonKey) {
    return json({ error: 'Server misconfigured' }, 500)
  }

  if (!geminiApiKey) {
    return json({ error: 'AI service unavailable' }, 500)
  }

  const supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: authHeader,
      },
    },
  })

  const {
    data: { user },
    error: authError,
  } = await supabaseClient.auth.getUser()

  if (authError || !user) {
    return json({ error: 'Unauthorized' }, 401)
  }

  const body = await req.json().catch(() => null)
  const message = String(body?.message || '').trim().slice(0, MAX_MESSAGE_LENGTH)
  const history = sanitizeHistory(body?.history)

  if (!message) {
    return json({ error: 'Message is required' }, 400)
  }

  try {
    const reply = await generateInformationalReply({
      apiKey: geminiApiKey,
      model: geminiModel,
      message,
      history,
    })

    return json({ reply }, 200)
  } catch (error) {
    console.error('[informational-ai-assistant] Gemini error:', error)
    return json({ error: 'Failed to generate assistant response' }, 500)
  }
})
