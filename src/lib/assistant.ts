export interface AssistantTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantResponse {
  reply: string;
  source: 'ai' | 'demo';
}

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/sheild-ai`;

export async function askAssistant(
  message: string,
  history: AssistantTurn[],
): Promise<AssistantResponse> {
  const res = await fetch(FN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message, history: history.slice(-10) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.error ?? `Assistant request failed (${res.status})`);
  }
  if (typeof body.reply !== 'string') {
    throw new Error('Assistant returned an unexpected response.');
  }
  return { reply: body.reply, source: body.source === 'ai' ? 'ai' : 'demo' };
}
