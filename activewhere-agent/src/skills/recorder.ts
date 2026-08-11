import type { SurovyUkon } from "../browser/session.js";
import { Target, type Step } from "./types.js";
import { info } from "../log.js";

/** Slová v popise prvku, ktoré prezrádzajú, že krok niečo zapisuje. */
const ZAPIS = /(ulož|uloz|save|odosl|potvrd|vytvor|zaevidu|vystav|zmaz|vymaz|odstrán|odstran|schvál|schval)/i;

/**
 * Zbiera úkony počas nahrávania.
 *
 * Skript v prehliadači posiela všetko, čo v ActiveWhere robíš, nepretržite —
 * tu sa rozhoduje, či nás to práve zaujíma.
 */
export class Nahravanie {
  private ukony: SurovyUkon[] = [];
  private bezi = false;
  private nazov = "";

  get aktivne(): boolean {
    return this.bezi;
  }

  start(nazov: string): void {
    this.ukony = [];
    this.nazov = nazov;
    this.bezi = true;
    info(`Nahrávam "${nazov}" — sprav úkon v ActiveWhere tak, ako ho robíš bežne.`);
  }

  prijmi(ukon: SurovyUkon): void {
    if (!this.bezi) return;
    this.ukony.push(ukon);
  }

  stop(): { nazov: string; kroky: Step[] } {
    this.bezi = false;
    const kroky = normalizuj(this.ukony);
    info(`Nahrávanie skončené: ${this.ukony.length} úkonov → ${kroky.length} krokov.`);
    return { nazov: this.nazov, kroky };
  }
}

/**
 * Zo surových udalostí spraví čitateľný postup.
 *
 * Pri písaní do poľa príde udalosť po každej zmene, kliknutie do poľa je len
 * umiestnenie kurzora a po každom kliku sa mení adresa — bez upratania by
 * postup mal desiatky zbytočných krokov.
 */
export function normalizuj(ukony: SurovyUkon[]): Step[] {
  const kroky: Step[] = [];

  for (const [i, ukon] of ukony.entries()) {
    const parsed = Target.safeParse(ukon.target);
    const target = parsed.success ? parsed.data : null;

    if (ukon.kind === "navigate") {
      // Adresu si pamätáme len ako východiskový bod. Ďalšie zmeny adresy sú
      // dôsledkom klikania, nie samostatným úkonom.
      if (i === 0 && ukon.url) {
        kroky.push({ kind: "navigate", target: null, url: ukon.url, zapisuje: false, popis: "Otvoriť obrazovku" });
      }
      continue;
    }

    if (!target) continue;

    const podpis = JSON.stringify(target.candidates[0] ?? {});

    if (ukon.kind === "fill") {
      const posledny = kroky.at(-1);
      // Písanie do toho istého poľa nahrádzame poslednou hodnotou.
      if (posledny?.kind === "fill" && JSON.stringify(posledny.target?.candidates[0] ?? {}) === podpis) {
        posledny.value = ukon.value ?? "";
        continue;
      }
      kroky.push({
        kind: "fill",
        target,
        value: ukon.value ?? "",
        zapisuje: false,
        popis: `Vyplniť ${target.popis}`,
      });
      continue;
    }

    if (ukon.kind === "select") {
      kroky.push({
        kind: "select",
        target,
        // Text položky prežije zmenu interných kódov lepšie než hodnota.
        value: ukon.popisHodnoty || ukon.value || "",
        zapisuje: false,
        popis: `Vybrať v ${target.popis}`,
      });
      continue;
    }

    if (ukon.kind === "press") {
      if (ukon.key !== "Enter") continue;
      kroky.push({ kind: "press", target, key: "Enter", zapisuje: false, popis: "Potvrdiť Enterom" });
      continue;
    }

    if (ukon.kind === "click" || ukon.kind === "check" || ukon.kind === "uncheck") {
      kroky.push({
        kind: ukon.kind,
        target,
        zapisuje: ZAPIS.test(target.popis),
        popis: `${ukon.kind === "click" ? "Kliknúť na" : "Prepnúť"} ${target.popis}`,
      });
    }
  }

  return kroky;
}
