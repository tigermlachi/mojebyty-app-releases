import { resolve } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import type { Config } from "../config.js";
import { RECORDER_SCRIPT } from "./recorder-script.js";
import { info, chyba } from "../log.js";

export type SurovyUkon = {
  kind: string;
  target?: unknown;
  value?: string;
  key?: string;
  url?: string;
  popisHodnoty?: string;
  at: number;
};

export type Relacia = {
  context: BrowserContext;
  /** Karta s ActiveWhere — na tejto sa pracuje. */
  crm: Page;
  /** Karta s ovládacím panelom — tu beží mikrofón. */
  panel: Page;
  zavri(): Promise<void>;
};

/**
 * Otvorí skutočný Google Chrome s vlastným profilom a dvomi kartami.
 *
 * Profil je dôležitý z dvoch dôvodov: ostávaš prihlásený v ActiveWhere aj po
 * reštarte, a povolenie mikrofónu si Chrome zapamätá. Preto `channel: "chrome"`
 * a nie vstavaný Chromium — ten nemá rozpoznávanie reči.
 */
export async function otvorRelaciu(
  cfg: Config,
  naUkon: (ukon: SurovyUkon) => void,
): Promise<Relacia> {
  const profil = resolve(process.cwd(), cfg.userDataDir);
  const panelUrl = `http://127.0.0.1:${cfg.port}/`;

  const context = await chromium.launchPersistentContext(profil, {
    channel: cfg.chromeChannel,
    headless: false,
    viewport: null,
    locale: cfg.locale,
    args: ["--start-maximized", "--disable-blink-features=AutomationControlled"],
  });

  // Mikrofón povolíme len panelu na localhoste, nie samotnému CRM.
  await context.grantPermissions(["microphone"], { origin: panelUrl }).catch(() => {
    chyba("Mikrofón sa nepodarilo povoliť vopred — Chrome sa opýta pri prvom použití.");
  });

  // Poradie je podstatné: väzba musí existovať skôr, než sa spustí skript,
  // ktorý ju volá.
  await context.exposeBinding("__awEmit", (_zdroj, payload: SurovyUkon) => {
    if (payload && typeof payload.kind === "string") naUkon(payload);
  });
  await context.addInitScript({ content: RECORDER_SCRIPT });

  const panel = context.pages()[0] ?? (await context.newPage());
  await panel.goto(panelUrl);

  const crm = await context.newPage();
  await crm.goto(cfg.crmUrl, { waitUntil: "domcontentloaded" }).catch(() => {
    chyba(`ActiveWhere na ${cfg.crmUrl} sa nenačítalo — adresu zmeníš v config.json.`);
  });
  await crm.bringToFront();

  info("Chrome je otvorený. Ak nie si v ActiveWhere prihlásený, prihlás sa teraz — zapamätá si to.");

  return {
    context,
    crm,
    panel,
    async zavri() {
      await context.close().catch(() => {});
    },
  };
}
