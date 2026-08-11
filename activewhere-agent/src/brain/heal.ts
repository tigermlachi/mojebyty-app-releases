import type { Page } from "playwright";
import type { Config } from "../config.js";
import { Target, type Candidate } from "../skills/types.js";
import type { Oprava } from "../browser/actions.js";
import { naText, podlaRef, snimka } from "../browser/snapshot.js";
import { struktura } from "./client.js";
import { info } from "../log.js";

const SCHEMA = {
  type: "object",
  properties: {
    ref: { type: ["string", "null"], description: "Značka prvku zo zoznamu, alebo null." },
    preco: { type: "string" },
  },
  required: ["ref", "preco"],
  additionalProperties: false,
} as const;

const SYSTEM = `Naučený postup pre CRM ActiveWhere sa zasekol: prvok, ktorý mal použiť,
sa na obrazovke nenašiel — pravdepodobne sa zmenil vzhľad aplikácie.

Dostaneš popis hľadaného prvku a zoznam toho, čo je na obrazovke teraz. Vyber
značku prvku, ktorý zodpovedá tomu istému účelu. Ak taký prvok nevidíš, vráť
null — je oveľa lepšie skončiť, než kliknúť vedľa. Rovnako vráť null, keď je
na výber viac rovnako pravdepodobných možností.`;

/**
 * Keď uložená cesta k prvku prestane platiť, nájde ho podľa slovného popisu.
 *
 * Nájdenú cestu vraciame aj ako nového kandidáta, takže sa postup sám opraví
 * a nabudúce už beží bez volania modelu.
 */
export async function dohladaj(
  cfg: Config,
  page: Page,
  target: Target,
  ucel: string,
): Promise<Oprava | null> {
  const s = await snimka(page);
  info(`Prvok "${target.popis}" nesedí — hľadám ho na obrazovke.`);

  const vysledok = await struktura<{ ref: string | null; preco: string }>({
    cfg,
    system: SYSTEM,
    maxTokens: 2000,
    schema: SCHEMA as unknown as Record<string, unknown>,
    sprava:
      `Hľadaný prvok: "${target.popis}" (${target.tag}${target.typ ? ` typu ${target.typ}` : ""})\n` +
      `Krok postupu: ${ucel}\n\n` +
      `Obrazovka teraz:\n${naText(s)}`,
  });

  if (!vysledok.ref) {
    info(`Nenašiel sa: ${vysledok.preco}`);
    return null;
  }

  const locator = podlaRef(page, vysledok.ref);
  if (!locator) return null;

  return { locator, candidate: await novyKandidat(page, vysledok.ref) };
}

/** Vytiahne zo stránky trvácnejší popis prvku, než je značka zo snímky. */
async function novyKandidat(page: Page, ref: string): Promise<Candidate | undefined> {
  const m = /^f(\d+)e\d+$/.exec(ref);
  if (!m || m[1] === undefined) return undefined;
  const frame = page.frames()[Number(m[1])];
  if (!frame || frame.isDetached()) return undefined;
  try {
    const surovy = await frame.evaluate(
      (r) => (window as unknown as { __awDescribe?: (x: string) => unknown }).__awDescribe?.(r),
      ref,
    );
    const parsed = Target.safeParse(surovy);
    // Prvý kandidát je ten najstabilnejší, aký sa o prvku dal zistiť.
    return parsed.success ? parsed.data.candidates[0] : undefined;
  } catch {
    return undefined;
  }
}
