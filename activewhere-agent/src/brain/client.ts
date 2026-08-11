import Anthropic from "@anthropic-ai/sdk";
import { apiKey, type Config } from "../config.js";

let klient: Anthropic | null = null;

export function claude(): Anthropic {
  if (!klient) klient = new Anthropic({ apiKey: apiKey() });
  return klient;
}

/**
 * Jedno zavolanie modelu, ktoré musí vrátiť JSON v danom tvare.
 *
 * Používa štruktúrovaný výstup, takže odpoveď netreba lúskať z textu ani
 * ošetrovať, že model pribalil vysvetlenie navyše.
 */
export async function struktura<T>(opts: {
  cfg: Config;
  system: string;
  sprava: string;
  schema: Record<string, unknown>;
  maxTokens?: number;
}): Promise<T> {
  const odpoved = await claude().messages.create({
    model: opts.cfg.model,
    max_tokens: opts.maxTokens ?? 4000,
    system: opts.system,
    thinking: { type: "adaptive" },
    output_config: {
      effort: opts.cfg.effort,
      format: { type: "json_schema", schema: opts.schema },
    },
    messages: [{ role: "user", content: opts.sprava }],
  });

  if (odpoved.stop_reason === "refusal") {
    throw new Error("Model požiadavku odmietol spracovať.");
  }

  const text = odpoved.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") {
    throw new Error("Model nevrátil žiadnu odpoveď.");
  }
  return JSON.parse(text.text) as T;
}
