import type { Page } from "playwright";
import type { Config } from "../config.js";
import { PrerusenePouzivatelom, vykonaj, type Kontext } from "../browser/actions.js";
import { dohladaj } from "../brain/heal.js";
import { pouziteParametre, type Skill } from "./types.js";
import type { SkillStore } from "./store.js";
import { chyba, hotovo, info } from "../log.js";

export type BehVysledok = {
  uspech: boolean;
  zhrnutie: string;
  precitane: Record<string, string>;
};

/**
 * Prehrá naučený postup krok po kroku.
 *
 * Kroky bežia deterministicky — bez volania modelu, takže rýchlo a
 * predvídateľne. Model vstupuje do hry len vtedy, keď sa prvok nenájde;
 * vtedy ho dohľadá a opravenú cestu si postup rovno uloží.
 */
export async function spustiPostup(opts: {
  cfg: Config;
  page: Page;
  skill: Skill;
  params: Record<string, string>;
  store: SkillStore;
  potvrd(otazka: string, detail: string): Promise<boolean>;
}): Promise<BehVysledok> {
  const { cfg, page, skill, params, store } = opts;

  const chybajuce = pouziteParametre(skill.steps).filter((p) => params[p] === undefined);
  if (chybajuce.length) {
    return {
      uspech: false,
      zhrnutie: `Chýba mi ${chybajuce.join(" a ")}. Povedz mi to a skúsime znova.`,
      precitane: {},
    };
  }

  const ctx: Kontext = {
    page,
    cfg,
    params,
    premenne: {},
    potvrd: opts.potvrd,
    dohladaj: (target, ucel) => dohladaj(cfg, page, target, ucel),
    opravene: false,
  };

  info(`Spúšťam postup "${skill.name}" (${skill.steps.length} krokov)`);

  for (const [i, step] of skill.steps.entries()) {
    try {
      await vykonaj(step, ctx);
    } catch (e) {
      if (e instanceof PrerusenePouzivatelom) {
        return { uspech: false, zhrnutie: "Zrušené — krok si nepotvrdil.", precitane: ctx.premenne };
      }
      const sprava = (e as Error).message;
      chyba(`Krok ${i + 1}/${skill.steps.length} zlyhal: ${sprava}`);
      store.zaznamenajVysledok(skill.name, false);
      return {
        uspech: false,
        zhrnutie: `Zasekol som sa na kroku ${i + 1}: ${sprava}`,
        precitane: ctx.premenne,
      };
    }
  }

  if (ctx.opravene) {
    store.save(skill);
    info("Postup som si opravil podľa aktuálnej podoby stránky.");
  }
  store.zaznamenajVysledok(skill.name, true);
  hotovo(`Postup "${skill.name}" dobehol.`);

  const precitane = Object.entries(ctx.premenne);
  const zhrnutie = precitane.length
    ? precitane.map(([k, v]) => `${k}: ${v}`).join(", ")
    : `Hotovo — ${skill.popis}`;

  return { uspech: true, zhrnutie, precitane: ctx.premenne };
}
