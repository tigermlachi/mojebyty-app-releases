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
  /** Hlavný model — samostatný režim v prehliadači, kde záleží na spoľahlivosti. */
  model: z.string().default("claude-opus-5"),
  /**
   * Lacný model na vysokoobjemové, jednoduché rozhodovanie: rozpoznanie
   * príkazu a triedenie mailov. Toto beží pri každej vete aj pri každom
   * mail, tak sa oplatí tu šetriť — bez straty na zápisoch do CRM, tie
   * naďalej rieši `model`.
   */
  modelRychly: z.string().default("claude-haiku-4-5"),
  effort: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  /** Pýtať sa pred krokom, ktorý niečo zapisuje alebo odosiela. */
  confirmWrites: z.boolean().default(true),
  /** Poistka proti zacykleniu v LLM režime. */
  maxAutopilotSteps: z.number().int().positive().default(25),
  stepTimeoutMs: z.number().int().positive().default(15000),

  mail: z
    .object({
      /** Kým je `false`, agent sa do schránky vôbec nepripája. */
      povolene: z.boolean().default(false),
      /** ID aplikácie zaregistrovanej v Azure — postup je v docs/outlook.md. */
      klientId: z.string().default(""),
      /** "organizations" pre firemný účet, "common" pre firemný aj osobný. */
      tenant: z.string().default("organizations"),
      tokenCache: z.string().default("./data/outlook-token.json"),
      /** Ktoré maily už agent videl — aby tá istá vec neprišla dvakrát. */
      videneSubor: z.string().default("./data/videne-maily.json"),
      kontrolaSekundy: z.number().int().min(30).default(180),
      /** Koľko mailov spracovať naraz. Drží náklady aj počet kariet v paneli. */
      maxNaDavku: z.number().int().positive().default(5),
      /**
       * Odosielatelia, ktorých agent preskočí bez čítania. Porovnáva sa
       * na časť adresy, takže "noreply" chytí aj "noreply@ktokolvek.sk".
       */
      ignorovatOd: z
        .array(z.string())
        .default(["noreply", "no-reply", "donotreply", "mailer-daemon", "newsletter"]),
      /** Koľko tvojich odoslaných mailov použiť na naučenie sa štýlu. */
      stylZoOdoslanych: z.number().int().min(0).default(25),
    })
    .default({}),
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
