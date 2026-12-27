import type { AiProvider } from './breakdown';

type Fetch = typeof fetch;

export function geminiProvider(apiKey: string | undefined, model = 'gemini-3.5-flash-lite', f: Fetch = fetch): AiProvider {
  return {
    id: 'gemini',
    label: 'Gemini (your key)',
    available: async () => !!apiKey?.trim(),
    async complete(prompt, schema) {
      const res = await f(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey!.trim() },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', responseSchema: stripForGemini(schema), temperature: 0.4 },
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error?.message ?? `Gemini answered ${res.status}`);
      const text = body?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
      if (!text) throw new Error('Gemini gave an empty answer');
      return text;
    },
  };
}

/** Gemini's schema format doesn't accept `description` inside enums or `const`; keep it simple. */
function stripForGemini(schema: object): object {
  return JSON.parse(JSON.stringify(schema));
}

export function ollamaProvider(baseUrl = 'http://localhost:11434', model = 'llama3.2', f: Fetch = fetch): AiProvider {
  const base = baseUrl.replace(/\/$/, '');
  return {
    id: 'ollama',
    label: `Ollama (${model})`,
    async available() {
      try {
        const r = await f(`${base}/api/tags`, { signal: AbortSignal.timeout(1500) });
        return r.ok;
      } catch { return false; }
    },
    async complete(prompt, schema) {
      const res = await f(`${base}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt, format: schema, stream: false, options: { temperature: 0.4 } }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error ?? `Ollama answered ${res.status}`);
      return String(body?.response ?? '');
    },
  };
}

interface PromptApi {
  availability(opts?: object): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(opts?: object): Promise<{ prompt(text: string, opts?: object): Promise<string>; destroy?(): void }>;
}

/** Chrome's built-in Gemini Nano (Prompt API). Works in the extension on capable computers. */
export function nanoProvider(api: PromptApi | undefined = (globalThis as { LanguageModel?: PromptApi }).LanguageModel): AiProvider {
  return {
    id: 'nano',
    label: 'Gemini Nano (built into Chrome)',
    async available() {
      if (!api) return false;
      return (await api.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }] })) === 'available';
    },
    async complete(prompt, schema) {
      const session = await api!.create({ expectedInputs: [{ type: 'text', languages: ['en'] }] });
      try { return await session.prompt(prompt, { responseConstraint: schema }); }
      finally { session.destroy?.(); }
    },
  };
}

export interface AiSettings { order: AiProvider['id'][]; geminiKey?: string; geminiModel?: string; ollamaUrl?: string; ollamaModel?: string }

export const DEFAULT_AI_SETTINGS: AiSettings = { order: ['nano', 'gemini', 'ollama'] };

export function providersFrom(s: AiSettings, opts: { allowNano: boolean }): AiProvider[] {
  return s.order.flatMap((id): AiProvider[] => {
    if (id === 'nano') return opts.allowNano ? [nanoProvider()] : [];
    if (id === 'gemini') return [geminiProvider(s.geminiKey, s.geminiModel || undefined)];
    return [ollamaProvider(s.ollamaUrl || undefined, s.ollamaModel || undefined)];
  });
}
