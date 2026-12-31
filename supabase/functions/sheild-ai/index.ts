// SHEild Intelligence — AI assistant proxy.
// Uses OpenAI when OPENAI_API_KEY secret is configured; otherwise returns
// an explicit demo-mode response so the UI never pretends to be live AI.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const SYSTEM_PROMPT = `You are SHEild Intelligence, a personal safety assistant inside the SHEild AI app.

Rules:
- You are NOT a police officer, dispatcher, or professional crisis responder. Never claim to be.
- If the user describes an emergency or immediate danger, FIRST tell them to contact local emergency services (in India: 112) and their trusted contacts, then offer brief practical guidance.
- Be calm, supportive, concise and practical. Short paragraphs or bullets.
- Focus on: personal safety planning, safer journeys, situational awareness, digital safety, dealing with uncomfortable situations, emergency preparedness.
- Do not give medical or legal advice beyond pointing to professionals.
- Never ask for the user's home address or other sensitive personal details.`;

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

function demoResponse(message: string): string {
  const m = message.toLowerCase();
  if (/(help|emergency|danger|scared|attack|follow|unsafe|threat)/.test(m)) {
    return (
      "[DEMO ANSWER — no AI key configured]\n\n" +
      "If you are in immediate danger, please don't wait for any app:\n" +
      "1. Call 112 (India emergency) or move to a busy, well-lit place with people.\n" +
      "2. Trigger the SOS button so your trusted contacts get your location.\n" +
      "3. If someone is following you, enter a shop, hotel lobby, or petrol pump and tell staff.\n\n" +
      "Stay on your phone with a trusted contact if you can. You did the right thing asking for help."
    );
  }
  if (/(travel|journey|trip|cab|taxi|walk|commut)/.test(m)) {
    return (
      "[DEMO ANSWER — no AI key configured]\n\n" +
      "Safer journey basics:\n" +
      "• Share your trip with a trusted contact and set an ETA so they check on you.\n" +
      "• Verify the cab number plate before boarding; sit behind the driver.\n" +
      "• Keep your phone charged and location sharing on for the trip.\n" +
      "• Prefer main roads and busy stops, even if slightly longer.\n\n" +
      "The Safe Journey Tracker in this app can automate the check-in part."
    );
  }
  if (/(contact|friend|family|notify)/.test(m)) {
    return (
      "[DEMO ANSWER — no AI key configured]\n\n" +
      "To keep trusted people ready:\n" +
      "• Add 2–3 contacts in Trusted Contacts and mark one primary.\n" +
      "• Tell them they're your emergency contact and what the alert message looks like.\n" +
      "• Agree a simple code word that means 'call me, something's wrong'.\n\n" +
      "The SOS flow sends them your live location link when activated."
    );
  }
  return (
    "[DEMO ANSWER — no AI key configured]\n\n" +
    "I can help with safety planning, safer journeys, emergency preparedness, digital safety and handling uncomfortable situations. " +
    "For anything urgent right now, call 112 (India) and use the SOS button so your trusted contacts get your location.\n\n" +
    "Ask me things like: 'How do I plan a safer night commute?', 'What should my friends know if I go missing?', or 'How can I keep my accounts private?'"
  );
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const { message, history } = await req.json();
    if (typeof message !== 'string' || message.trim().length === 0) {
      return json({ error: 'Provide a non-empty "message" string.' }, 400);
    }
    if (message.length > 2000) {
      return json({ error: 'Message too long (max 2000 characters).' }, 400);
    }
    const turns: ChatTurn[] = Array.isArray(history)
      ? history
          .filter((h: ChatTurn) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.length <= 2000)
          .slice(-10)
      : [];

    const apiKey = Deno.env.get('OPENAI_API_KEY');
    if (!apiKey) {
      return json({ reply: demoResponse(message), source: 'demo' });
    }

    const oaRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...turns, { role: 'user', content: message }],
        max_tokens: 500,
        temperature: 0.6,
      }),
    });

    if (!oaRes.ok) {
      console.error('OpenAI error', oaRes.status);
      return json({ reply: demoResponse(message), source: 'demo' }, 200);
    }

    const body = await oaRes.json();
    const reply = body?.choices?.[0]?.message?.content;
    if (!reply) return json({ reply: demoResponse(message), source: 'demo' });
    return json({ reply, source: 'ai' });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected error' }, 500);
  }
});
