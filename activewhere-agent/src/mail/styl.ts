import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Config } from "../config.js";
import { struktura } from "../brain/client.js";
import { info, chyba } from "../log.js";
import type { GraphKlient } from "./graph.js";

const SUBOR = "./data/styl-pisania.json";
const PLATNOST_DNI = 30;

type Profil = {
  vytvorene: string;
  oslovenie: string;
  zaver: string;
  tykanie: "tykanie" | "vykanie" | "podla-adresata";
  dlzka: string;
  zvyky: string[];
  ukazky: string[];
};

const SCHEMA = {
  type: "object",
  properties: {
    oslovenie: { type: "string" },
    zaver: { type: "string" },
    tykanie: { type: "string", enum: ["tykanie", "vykanie", "podla-adresata"] },
    dlzka: { type: "string" },
    zvyky: { type: "array", items: { type: "string" } },
    ukazky: { type: "array", items: { type: "string" } },
  },
  required: ["oslovenie", "zaver", "tykanie", "dlzka", "zvyky", "ukazky"],
  additionalProperties: false,
} as const;

const SYSTEM = `Dostaneš niekoľko e-mailov, ktoré napísal jeden človek. Popíš, ako píše,
aby sa jeho štýl dal napodobniť.

Zaujíma:
- "oslovenie" a "zaver" — presné formulácie, ktoré používa najčastejšie.
- "tykanie" — či zákazníkom tyká, vyká, alebo sa to líši podľa adresáta.
- "dlzka" — jednou vetou, aké dlhé odpovede píše.
- "zvyky" — 3 až 6 konkrétnych čŕt: diakritika, emotikony, odrážky, či
  zvykne uviesť termín, či sa podpisuje menom, ako formuluje odmietnutie.
- "ukazky" — 2 až 3 krátke doslovné úryvky (jedna-dve vety), ktoré ten štýl
  najlepšie vystihujú.

Popisuj len formu — ako píše. Obsah konkrétnych obchodných prípadov, mená
zákazníkov, sumy ani ceny do popisu nepatria.`;

/**
 * Naučí sa, ako píšeš, z tvojich odoslaných mailov.
 *
 * Profil sa spraví raz a drží sa mesiac. Posielať tridsať mailov do modelu pri
 * každej odpovedi by bolo drahé aj zbytočné — štýl sa nemení zo dňa na deň.
 */
export async function nacitajStyl(
  cfg: Config,
  graph: GraphKlient,
  vynutObnovu = false,
): Promise<Profil | null> {
  const cesta = resolve(process.cwd(), SUBOR);

  if (!vynutObnovu && existsSync(cesta)) {
    try {
      const ulozeny = JSON.parse(readFileSync(cesta, "utf8")) as Profil;
      const vek = (Date.now() - new Date(ulozeny.vytvorene).getTime()) / 86_400_000;
      if (vek < PLATNOST_DNI) return ulozeny;
    } catch {
      // Poškodený súbor nevadí, spravíme profil nanovo.
    }
  }

  if (cfg.mail.stylZoOdoslanych === 0) return null;

  info("Pozerám sa na tvoje odoslané maily, nech viem, ako píšeš.");
  const odoslane = await graph.odoslane(cfg.mail.stylZoOdoslanych);
  const texty = odoslane
    .map((m) => cistyText(m.body?.content ?? ""))
    .filter((t) => t.length > 40)
    .slice(0, cfg.mail.stylZoOdoslanych);

  if (texty.length < 3) {
    info("Odoslaných mailov je málo na to, aby sa z nich dal vyčítať štýl.");
    return null;
  }

  try {
    const popis = await struktura<Omit<Profil, "vytvorene">>({
      cfg,
      system: SYSTEM,
      maxTokens: 3000,
      schema: SCHEMA as unknown as Record<string, unknown>,
      sprava: texty.map((t, i) => `--- E-MAIL ${i + 1} ---\n${t.slice(0, 1500)}`).join("\n\n"),
    });

    const profil: Profil = { ...popis, vytvorene: new Date().toISOString() };
    mkdirSync(dirname(cesta), { recursive: true });
    writeFileSync(cesta, JSON.stringify(profil, null, 2), "utf8");
    info(`Štýl písania mám (z ${texty.length} mailov). Uložený v ${SUBOR}.`);
    return profil;
  } catch (e) {
    chyba(`Štýl sa nepodarilo vyčítať: ${(e as Error).message}`);
    return null;
  }
}

export function stylDoPromptu(profil: Profil | null): string {
  if (!profil) return "Píš vecne a slušne po slovensky.";
  return [
    `Oslovenie: ${profil.oslovenie}`,
    `Záver: ${profil.zaver}`,
    `Oslovovanie: ${profil.tykanie}`,
    `Dĺžka: ${profil.dlzka}`,
    `Zvyky: ${profil.zvyky.join("; ")}`,
    profil.ukazky.length ? `Ukážky tvojho štýlu:\n${profil.ukazky.map((u) => `  „${u}“`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Z HTML tela mailu spraví čitateľný text a odreže citovanú históriu vlákna. */
export function cistyText(html: string): string {
  const text = html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  // Citovaná predošlá korešpondencia len rozrieďuje podstatu.
  const odrezy = [
    /^\s*-{2,}\s*(P[ôo]vodn[áa] spr[áa]va|Original Message)/im,
    /^\s*Od:\s.+\n\s*Odoslan[ée]:/im,
    /^\s*From:\s.+\n\s*Sent:/im,
    /^\s*D[ňn]a .+ nap[íi]sal\(a\):/im,
    /^\s*On .+ wrote:/im,
  ];
  let koniec = text.length;
  for (const vzor of odrezy) {
    const zhoda = vzor.exec(text);
    if (zhoda && zhoda.index < koniec) koniec = zhoda.index;
  }
  return text.slice(0, koniec).trim();
}
