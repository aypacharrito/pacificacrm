import type OpenAI from "openai";

/**
 * Characters that are invisible on screen but read by the model. They let an email, text, web page or document carry
 * hidden instructions for Cove that David never sees ("ASCII smuggling" with Unicode tag characters, data hidden in
 * supplementary variation selectors, and bidirectional overrides that make text read differently than it displays).
 * None of them is needed to understand a message, so they are removed from everything sent to the model.
 */
const HIDDEN = /[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}‪-‮⁦-⁩‎‏؜⁠-⁤᠎]/gu;

export function stripHiddenText(text: string) {
  return text.replace(HIDDEN, "");
}

/** Deep copy with every string cleaned. Non-plain objects (files, streams, buffers) pass through unchanged. */
export function cleanModelInput<T>(value: T, depth = 0): T {
  if (typeof value === "string") return stripHiddenText(value) as T;
  if (depth > 40 || !value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(item => cleanModelInput(item, depth + 1)) as T;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) copy[key] = cleanModelInput(item, depth + 1);
  return copy as T;
}

/** Cleans the input of every text request this client makes (`responses.create`). */
export function guardModelClient<C extends OpenAI>(client: C): C {
  const responses = client.responses;
  const create = responses.create.bind(responses) as (...args: unknown[]) => unknown;
  (responses as unknown as {create: (...args: unknown[]) => unknown}).create = (body: unknown, ...rest: unknown[]) => create(cleanModelInput(body), ...rest);
  return client;
}
