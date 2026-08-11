import type { Locator, Page } from "playwright";
import type { Config } from "../config.js";
import { dosad, type Candidate, type Step, type Target } from "../skills/types.js";
import { najdi } from "./target.js";
import { krok } from "../log.js";

export type Oprava = { locator: Locator; candidate?: Candidate };

export type Kontext = {
  page: Page;
  cfg: Config;
  /** Hodnoty, ktoré si agent vytiahol z tvojej vety. */
  params: Record<string, string>;
  /** Hodnoty prečítané zo stránky počas behu (kroky typu "read"). */
  premenne: Record<string, string>;
  /** Opýta sa cez panel a počká na tvoju odpoveď. */
  potvrd(otazka: string, detail: string): Promise<boolean>;
  /** Keď uložený popis prvku už nesedí, nech ho dohľadá Claude. */
  dohladaj(target: Target, ucel: string): Promise<Oprava | null>;
  /** Nastaví sa, keď sa postup počas behu opravil a treba ho uložiť. */
  opravene: boolean;
};

export class PrerusenePouzivatelom extends Error {
  constructor() {
    super("Zrušené — nepotvrdil si krok.");
  }
}

/** Vykoná jeden krok. Pri kroku typu "read" vráti prečítaný text. */
export async function vykonaj(step: Step, ctx: Kontext): Promise<string | undefined> {
  const hodnoty = { ...ctx.params, ...ctx.premenne };
  const value = step.value === undefined ? undefined : dosad(step.value, hodnoty);
  const url = step.url === undefined ? undefined : dosad(step.url, hodnoty);

  if (step.kind === "wait") {
    await ctx.page.waitForTimeout(step.ms ?? 500);
    return undefined;
  }

  if (step.kind === "navigate") {
    if (!url) throw new Error("Krok 'navigate' nemá adresu.");
    krok(`Otváram ${url}`);
    await ctx.page.goto(url, { waitUntil: "domcontentloaded", timeout: ctx.cfg.stepTimeoutMs });
    return undefined;
  }

  if (step.kind === "press" && !step.target) {
    await ctx.page.keyboard.press(step.key ?? "Enter");
    return undefined;
  }

  if (!step.target) throw new Error(`Krok '${step.kind}' nemá určený prvok.`);

  if (step.zapisuje && ctx.cfg.confirmWrites) {
    const povolene = await ctx.potvrd(
      popisKroku(step, value),
      `${step.kind} · ${step.target.popis}`,
    );
    if (!povolene) throw new PrerusenePouzivatelom();
  }

  const locator = await ziskajLocator(step, ctx);
  krok(popisKroku(step, value));

  const cakanie = { timeout: ctx.cfg.stepTimeoutMs };
  switch (step.kind) {
    case "click":
      await locator.click(cakanie);
      return undefined;
    case "fill":
      await locator.fill(value ?? "", cakanie);
      return undefined;
    case "select":
      // Najprv skúsime podľa hodnoty, potom podľa toho, čo je v zozname vidieť —
      // ActiveWhere niekedy mení interné kódy položiek.
      await locator
        .selectOption({ value: value ?? "" }, cakanie)
        .catch(() => locator.selectOption({ label: value ?? "" }, cakanie));
      return undefined;
    case "check":
      await locator.check(cakanie);
      return undefined;
    case "uncheck":
      await locator.uncheck(cakanie);
      return undefined;
    case "press":
      await locator.press(step.key ?? "Enter", cakanie);
      return undefined;
    case "read": {
      const text = (await precitaj(locator)).trim();
      if (step.ulozAko) ctx.premenne[step.ulozAko] = text;
      return text;
    }
    default:
      throw new Error(`Neznámy druh kroku: ${step.kind}`);
  }
}

async function ziskajLocator(step: Step, ctx: Kontext): Promise<Locator> {
  const target = step.target;
  if (!target) throw new Error("Krok nemá prvok.");

  const najdene = await najdi(ctx.page, target, ctx.cfg.stepTimeoutMs);
  if (najdene) {
    // Kandidát ďalej v poradí znamená, že sa stránka trochu zmenila. Beh to
    // prežije, ale stojí za zmienku v denníku.
    if (najdene.poradie > 0) {
      krok(`(prvok "${target.popis}" nájdený náhradnou cestou)`);
    }
    return najdene.locator;
  }

  const oprava = await ctx.dohladaj(target, popisKroku(step, step.value));
  if (!oprava) {
    throw new Error(`Na stránke som nenašiel: ${target.popis}`);
  }
  if (oprava.candidate) {
    // Novú cestu k prvku dáme na začiatok, aby nabudúce zabrala hneď.
    target.candidates.unshift(oprava.candidate);
    ctx.opravene = true;
  }
  return oprava.locator;
}

async function precitaj(locator: Locator): Promise<string> {
  const tag = await locator.evaluate((el) => el.tagName.toLowerCase()).catch(() => "");
  if (tag === "input" || tag === "textarea" || tag === "select") {
    return (await locator.inputValue().catch(() => "")) || "";
  }
  return (await locator.innerText().catch(() => "")) || "";
}

export function popisKroku(step: Step, value?: string): string {
  const kam = step.target?.popis ?? step.url ?? "";
  switch (step.kind) {
    case "click":
      return `Kliknúť na "${kam}"`;
    case "fill":
      return `Vyplniť "${kam}" hodnotou "${value ?? ""}"`;
    case "select":
      return `Vybrať "${value ?? ""}" v "${kam}"`;
    case "check":
      return `Zaškrtnúť "${kam}"`;
    case "uncheck":
      return `Odškrtnúť "${kam}"`;
    case "press":
      return `Stlačiť ${step.key ?? "Enter"}${kam ? ` v "${kam}"` : ""}`;
    case "navigate":
      return `Otvoriť ${step.url ?? ""}`;
    case "read":
      return `Prečítať "${kam}"`;
    case "wait":
      return `Počkať ${step.ms ?? 500} ms`;
  }
}
