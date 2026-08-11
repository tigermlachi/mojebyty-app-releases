import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { config as loadEnv } from "dotenv";
import { z } from "zod";

loadEnv();

const Schema = z.object({
  /** Adresa, na ktorej beží ActiveWhere. */
  crmUrl: z.string().url(),
  /** Port, na ktorom počúva ovládací panel (localhost). */
  port: z.number().int().positive().default(4300),
  /** Priečinok s profilom Chrome — vďaka nemu ostávaš prihlásený. */
  userDataDir: z.string().default("./chrome-profile"),
  /** "chrome" = skutočný Google Chrome (potrebný pre rozpoznávanie reči). */
  chromeChannel: z.string().default("chrome"),
  locale: z.string().default("sk-SK"),
  model: z.string().default("claude-opus-5"),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  /** Pýtať sa pred krokom, ktorý niečo zapisuje alebo odosiela. */
  confirmWrites: z.boolean().default(true),
  /** Poistka proti zacykleniu v LLM režime. */
  maxAutopilotSteps: z.number().int().positive().default(25),
  stepTimeoutMs: z.number().int().positive().default(15000),
});

export type Config = z.infer<typeof Schema>;

export function loadConfig(): Config {
  const path = resolve(process.cwd(), "config.json");
  if (!existsSync(path)) {
    throw new Error(
      "Chýba config.json. Skopíruj config.example.json na config.json a uprav crmUrl.",
    );
  }
  const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;

  if (process.env.AW_CRM_URL) raw.crmUrl = process.env.AW_CRM_URL;
  if (process.env.AW_PORT) raw.port = Number(process.env.AW_PORT);

  const parsed = Schema.safeParse(raw);
  if (!parsed.success) {
    const detaily = parsed.error.issues
      .map((i) => `  ${i.path.join(".") || "(koreň)"}: ${i.message}`)
      .join("\n");
    throw new Error(`config.json je zlý:\n${detaily}`);
  }
  return parsed.data;
}

export function apiKey(): string {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new Error(
      "Chýba ANTHROPIC_API_KEY. Skopíruj .env.example na .env a vlož kľúč z console.anthropic.com.",
    );
  }
  return key;
}
