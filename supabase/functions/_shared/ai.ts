// OpenAI helpers for Spark Finder Arena. The API key stays in Edge Function secrets.
// Every helper returns null (or a built-in fallback) when the key is missing or OpenAI is slow,
// so the game never waits on AI.
import { roles } from "./roles.ts";

export const INDUSTRIES: Record<string, { name: string; icon: string; subject: string }> = {
  aerospace: { name: "Engineering", icon: "🚀", subject: "Maths and Science" },
  medicine: { name: "Medicine", icon: "🩺", subject: "Science" },
  health: { name: "Health", icon: "🌱", subject: "PE and Science" },
  civil: { name: "Civil engineering", icon: "🌉", subject: "Maths and Art" },
  finance: { name: "Finance", icon: "💰", subject: "Maths" },
  service: { name: "Civil service", icon: "🚒", subject: "English and Character Education" },
  education: { name: "Education", icon: "📚", subject: "English" },
};

type Role = (typeof roles)[number];
const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];

async function chatJSON(system: string, user: string, timeoutMs = 8000): Promise<Record<string, unknown> | null> {
  const key = Deno.env.get("OPENAI_API_KEY");
  if (!key) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("OPENAI_MODEL") ?? "gpt-4o-mini",
        response_format: { type: "json_object" },
        max_completion_tokens: 1200,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
    });
    if (!res.ok) {
      console.error("OpenAI error", res.status, (await res.text()).slice(0, 400));
      return null;
    }
    const data = await res.json();
    return JSON.parse(data.choices?.[0]?.message?.content ?? "null");
  } catch (err) {
    console.error("OpenAI request failed", String(err));
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const isText = (v: unknown, min: number, max: number) => typeof v === "string" && v.trim().length >= min && v.trim().length <= max;

/** A fresh "Spark Riddle" question about a real Spark Finder career, ready to insert into public.questions. */
export async function generateRiddle(industry?: string) {
  const pool = industry ? roles.filter((r) => r.industry === industry) : roles;
  const role: Role = pick(pool.length ? pool : roles);
  const ind = INDUSTRIES[role.industry];
  const out = await chatJSON(
    "You write one multiple-choice quiz question for children aged 8 to 12 in Singapore who are exploring careers. " +
      "Keep it accurate, kind and simple: at most 30 words, no trick questions, no brand names, no real people. " +
      'Reply with JSON only: {"prompt": string, "options": [three short strings], "answer": index 0-2 of the one correct option, "explanation": one short sentence}.',
    `Career: ${role.name} (${role.archetype}), in ${ind?.name ?? role.industry}. What they do: ${role.description}\n` +
      "Write a riddle-style question where the child guesses something this person does at work, a tool they use, or a school subject that helps them.",
  );
  if (!out || !isText(out.prompt, 10, 260) || !isText(out.explanation, 3, 300)) return null;
  const options = out.options;
  const answer = Number(out.answer);
  if (!Array.isArray(options) || options.length !== 3 || !options.every((o) => isText(o, 1, 90))) return null;
  if (!Number.isInteger(answer) || answer < 0 || answer > 2) return null;
  // Shuffle so the right answer isn't always in the same spot.
  const tagged = options.map((text: string, i: number) => ({ text: text.trim(), ok: i === answer }));
  for (let i = tagged.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  return {
    industry: role.industry,
    role_id: role.id,
    role_name: role.name,
    icon: role.icon,
    kind: "ai",
    prompt: String(out.prompt).trim(),
    options: tagged.map((t) => t.text),
    answer: tagged.findIndex((t) => t.ok),
    explanation: String(out.explanation).trim(),
    source: "openai",
  };
}

/** Picks a career that fits the industries the player did best in, with a short personal message. */
export async function careerMatch(runInd: Record<string, number>, allInd: Record<string, number>, name: string) {
  const ranked = Object.keys(INDUSTRIES).sort((a, b) =>
    ((runInd[b] ?? 0) * 10 + (allInd[b] ?? 0)) - ((runInd[a] ?? 0) * 10 + (allInd[a] ?? 0))
  );
  const top = ranked[0];
  const candidates = roles.filter((r) => r.industry === top);
  const ind = INDUSTRIES[top];
  const out = await chatJSON(
    "You are a warm career guide for children aged 8 to 12 in Singapore. Reply with JSON only: " +
      '{"role_id": one id from the list, "message": two short upbeat sentences (max 45 words) that speak to the child by name, ' +
      "say why this career could suit them, and name one school subject that helps}.",
    `Child's name: ${name}. They answered best about ${ind.name}. Correct answers by industry this game: ${JSON.stringify(runInd)}.\n` +
      `Careers to choose from:\n${candidates.map((r) => `- ${r.id}: ${r.name}, ${r.archetype}. ${r.description}`).join("\n")}`,
    6000,
  );
  const aiRole = out && candidates.find((r) => r.id === out.role_id);
  const role = aiRole ?? pick(candidates);
  const message = aiRole && isText(out!.message, 10, 400)
    ? String(out!.message).trim()
    : `${name}, you found the most sparks in ${ind.name}! You could be a ${role.name}, ${role.archetype.replace(/^The /, "the ")}. ${role.description} ${ind.subject} will help you get there.`;
  return { industry: top, role_id: role.id, role_name: role.name, icon: role.icon, archetype: role.archetype, message, ai: Boolean(aiRole) };
}
