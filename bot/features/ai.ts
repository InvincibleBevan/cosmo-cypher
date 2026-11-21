import { config } from "../config";

export async function answerWithAI(prompt: string) {
  if (!config.aiEnabled || !config.aiApiKey) {
    return "AI is off. The owner can enable it with AI_ENABLED=true and configure AI_API_KEY.";
  }
  if (prompt.length > 1200) return "Keep AI prompts under 1,200 characters.";

  let endpoint: URL;
  try {
    endpoint = new URL(`${config.aiBaseUrl.replace(/\/+$/, "")}/chat/completions`);
  } catch {
    return "AI provider configuration is invalid.";
  }
  if (endpoint.protocol !== "https:") return "AI provider URL must use HTTPS.";

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.aiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.aiModel,
        messages: [
          { role: "system", content: "You are the optional assistant feature in COSMO-CYPHER. Be helpful, concise, and do not claim to perform actions you cannot perform." },
          { role: "user", content: prompt },
        ],
        max_tokens: 500,
        temperature: 0.7,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return "The configured AI provider could not answer right now.";
    const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
    const answer = payload.choices?.[0]?.message?.content?.trim();
    return answer?.slice(0, 3500) || "The AI provider returned an empty answer.";
  } catch {
    return "The AI provider timed out or is unavailable. Try again later.";
  }
}
