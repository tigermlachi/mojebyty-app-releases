import type { Page } from "playwright";
import type { Config } from "../config.js";
import type { SkillStore } from "../skills/store.js";
import { spustiPostup } from "../skills/runner.js";
import { samostatne } from "../brain/autopilot.js";
import { chyba, hotovo, info } from "../log.js";
import type { PlanKuSchvaleniu } from "./types.js";

export type VykonVysledok = {
  hotove: number;
  celkom: number;
  riadky: string[];
};

/**
 * Vykoná plán, ktorý si schválil.
 *
 * Zámery idú v poradí a pri prvom neúspechu sa končí. Pokračovať po chybe by
 * znamenalo stavať ďalšie kroky na niečom, čo nedopadlo — pri zápisoch do CRM
 * je lacnejšie zastaviť a povedať, kde to viazlo.
 */
export async function vykonajPlan(opts: {
  cfg: Config;
  page: Page;
  store: SkillStore;
  polozka: PlanKuSchvaleniu;
  potvrd(otazka: string, detail: string): Promise<boolean>;
}): Promise<VykonVysledok> {
  const { cfg, page, store, polozka } = opts;
  const zamery = polozka.plan.zamery;
  const riadky: string[] = [];
  let hotove = 0;

  info(`Vykonávam schválený plán k mailu „${polozka.sprava.predmet}“ (${zamery.length} úkonov).`);

  for (const [i, zamer] of zamery.entries()) {
    const cislo = `${i + 1}/${zamery.length}`;
    try {
      if (zamer.postup) {
        const skill = store.get(zamer.postup);
        if (!skill) throw new Error(`postup „${zamer.postup}“ neexistuje`);
        const vysledok = await spustiPostup({
          cfg,
          page,
          skill,
          params: Object.fromEntries(zamer.params.map((p) => [p.name, p.value])),
          store,
          potvrd: opts.potvrd,
        });
        if (!vysledok.uspech) throw new Error(vysledok.zhrnutie);
        riadky.push(`${cislo} ✓ ${zamer.popis}`);
      } else {
        const vysledok = await samostatne({ cfg, page, potvrd: opts.potvrd }, zamer.zadanie || zamer.popis);
        riadky.push(`${cislo} ✓ ${zamer.popis} — ${vysledok.zhrnutie}`);
      }
      hotove += 1;
    } catch (e) {
      const sprava = (e as Error).message;
      chyba(`Úkon ${cislo} zlyhal: ${sprava}`);
      riadky.push(`${cislo} ✗ ${zamer.popis} — ${sprava}`);
      riadky.push(`Zvyšné úkony som nespúšťal, aby sa nestavalo na nedokončenom.`);
      return { hotove, celkom: zamery.length, riadky };
    }
  }

  hotovo(`Plán vykonaný: ${hotove}/${zamery.length}.`);
  return { hotove, celkom: zamery.length, riadky };
}
