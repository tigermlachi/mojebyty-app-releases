import type { Frame, FrameLocator, Locator, Page } from "playwright";
import type { Candidate, Target } from "../skills/types.js";

export type Najdene = {
  locator: Locator;
  /** Poradie kandidáta, ktorý zabral. 0 = ten najspoľahlivejší. */
  poradie: number;
  candidate: Candidate;
};

type Scope = Page | Frame | FrameLocator;

/**
 * Nájde prvok podľa uloženého popisu.
 *
 * Kandidátov skúša v poradí od najstabilnejšieho (data-testid) po
 * najkrehkejší (cesta cez CSS) a berie prvý, ktorý sedí presne na jeden
 * viditeľný prvok. Keď žiadny nesadne, vráti `null` — vtedy sa prehrávanie
 * obráti na Claude, nech prvok dohľadá podľa slovného popisu.
 */
export async function najdi(
  page: Page,
  target: Target,
  timeoutMs: number,
): Promise<Najdene | null> {
  const scope = rozsah(page, target);
  const lehota = Math.max(500, Math.floor(timeoutMs / Math.max(1, target.candidates.length)));

  for (const [poradie, candidate] of target.candidates.entries()) {
    const locator = zostav(scope, candidate);
    if (!locator) continue;
    try {
      // Počkáme, kým sa prvok objaví — ActiveWhere načítava obsah po častiach,
      // takže hneď po kliknutí tam ešte byť nemusí.
      await locator.first().waitFor({ state: "visible", timeout: lehota });
    } catch {
      continue;
    }
    const pocet = await locator.count();
    if (pocet === 0) continue;
    // Viac zhôd = popis nie je jednoznačný. Pri poslednom kandidátovi radšej
    // vezmeme prvý viditeľný, než by sme sa vzdali.
    if (pocet > 1 && poradie < target.candidates.length - 1) continue;
    return { locator: locator.first(), poradie, candidate };
  }
  return null;
}

function rozsah(page: Page, target: Target): Scope {
  if (!target.frame) return page;
  // ActiveWhere vkladá časti rozhrania do iframe-ov. Meno je stabilnejšie než
  // adresa, ktorá často nesie identifikátory záznamu.
  if (target.frame.name) return page.frameLocator(`iframe[name="${cssEscape(target.frame.name)}"]`);
  const podlaUrl = page.frames().find((f) => f.url() === target.frame?.url);
  return podlaUrl ?? page;
}

function zostav(scope: Scope, candidate: Candidate): Locator | null {
  switch (candidate.kind) {
    case "attr":
      return scope.locator(`[${candidate.attr}="${cssEscape(candidate.value)}"]`);
    case "role":
      return scope.getByRole(candidate.role as Parameters<Page["getByRole"]>[0], {
        name: candidate.name,
        exact: false,
      });
    case "label":
      return scope.getByLabel(candidate.value, { exact: false });
    case "placeholder":
      return scope.getByPlaceholder(candidate.value, { exact: false });
    case "text":
      return scope.getByText(candidate.value, { exact: false });
    case "css":
      return candidate.value ? scope.locator(candidate.value) : null;
  }
}

function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}
