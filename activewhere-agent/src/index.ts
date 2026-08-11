import { loadConfig } from "./config.js";
import { Panel, type ZPanela } from "./server.js";
import { otvorRelaciu, type Relacia } from "./browser/session.js";
import { SkillStore } from "./skills/store.js";
import { Nahravanie } from "./skills/recorder.js";
import { spustiPostup } from "./skills/runner.js";
import { rozhodni } from "./brain/router.js";
import { samostatne } from "./brain/autopilot.js";
import { zovseobecni } from "./brain/generalize.js";
import type { Skill } from "./skills/types.js";
import { chyba, hotovo, info } from "./log.js";

const cfg = loadConfig();
const store = new SkillStore();
const nahravanie = new Nahravanie();
const panel = new Panel(cfg.port);

let relacia: Relacia | null = null;
let pracuje = false;
let zrusene = false;
/** Postup čakajúci na tvoje schválenie, kým sa uloží na disk. */
let navrh: Skill | null = null;

store.load();
await panel.start();
relacia = await otvorRelaciu(cfg, (ukon) => nahravanie.prijmi(ukon));

const stav = () => panel.posli({ t: "stav", nahrava: nahravanie.aktivne, pracuje });
const povedz = (text: string) => panel.posli({ t: "povedz", text });

/**
 * Potvrdzovacia brána pre všetky kroky, ktoré niečo zapisujú.
 * Keď medzitým stlačíš Stop, ďalší krok už neprejde.
 */
const potvrd = async (otazka: string, detail: string): Promise<boolean> => {
  if (zrusene) return false;
  return panel.opytajSa(otazka, detail);
};

panel.na((msg) => {
  void obsluz(msg).catch((e) => {
    chyba((e as Error).message);
    povedz(`Nepodarilo sa to: ${(e as Error).message}`);
    pracuje = false;
    stav();
  });
});

async function obsluz(msg: ZPanela): Promise<void> {
  switch (msg.t) {
    case "postupy":
      panel.posli({
        t: "postupy",
        polozky: store.all().map((s) => ({ name: s.name, popis: s.popis })),
      });
      return;

    case "stop":
      zrusene = true;
      info("Stop — po najbližšom potvrdzovacom kroku sa práca preruší.");
      return;

    case "nahravaj":
      if (pracuje) {
        povedz("Počkaj, ešte pracujem.");
        return;
      }
      nahravanie.start(msg.nazov);
      povedz(`Nahrávam „${msg.nazov}“. Sprav ten úkon v ActiveWhere ako obvykle.`);
      stav();
      return;

    case "koniec-nahravania": {
      const { nazov, kroky } = nahravanie.stop();
      stav();
      if (kroky.length === 0) {
        povedz("Nezachytil som žiadny úkon, tak neukladám nič.");
        return;
      }
      povedz("Mám to. Robím z toho postup, chvíľu strpenia.");
      navrh = await zovseobecni(cfg, nazov, kroky);
      ponukniNavrh(navrh);
      return;
    }

    case "uloz-navrh": {
      const cakajuci = navrh;
      navrh = null;
      if (!cakajuci) return;
      if (!msg.ulozit) {
        povedz("Dobre, zahodené.");
        return;
      }
      store.save(cakajuci);
      hotovo(`Uložený postup "${cakajuci.name}".`);
      povedz(`Uložené ako „${cakajuci.name}“. Nabudúce stačí povedať.`);
      return;
    }

    case "veta":
      await spracujVetu(msg.text);
      return;

    case "odpoved":
      // Odpovede na otázky rieši priamo Panel.
      return;
  }
}

async function spracujVetu(veta: string): Promise<void> {
  if (!relacia) return;
  if (pracuje) {
    povedz("Ešte pracujem na predošlom. Daj mi chvíľu.");
    return;
  }
  if (nahravanie.aktivne) {
    povedz("Práve nahrávam postup. Najprv nahrávanie ukonči.");
    return;
  }

  pracuje = true;
  zrusene = false;
  stav();
  try {
    const r = await rozhodni(cfg, veta, store.all());
    if (r.odpoved) povedz(r.odpoved);

    if (r.rezim === "odpoved") return;

    const params = Object.fromEntries(r.params.map((p) => [p.name, p.value]));

    if (r.rezim === "postup") {
      const skill = r.postup ? store.get(r.postup) : undefined;
      if (!skill) {
        povedz("Ten postup nepoznám, skúsim to teda ručne.");
        await autopilot(veta);
        return;
      }
      const chybajuce = skill.params
        .filter((p) => p.povinny && params[p.name] === undefined)
        .map((p) => p.popis);
      if (chybajuce.length) {
        povedz(`Ešte mi chýba: ${chybajuce.join(", ")}. Povedz to a spustím to.`);
        return;
      }
      const vysledok = await spustiPostup({
        cfg,
        page: relacia.crm,
        skill,
        params,
        store,
        potvrd,
      });
      povedz(vysledok.zhrnutie);
      return;
    }

    await autopilot(veta);
  } finally {
    pracuje = false;
    stav();
  }
}

async function autopilot(zadanie: string): Promise<void> {
  if (!relacia) return;
  const vysledok = await samostatne(
    { cfg, page: relacia.crm, potvrd },
    zadanie,
  );
  povedz(vysledok.zhrnutie);

  // Keď to bola skutočná práca a nie len prezeranie, ponúkneme uloženie —
  // presne takto sa agent postupne učí to, čo doteraz nevedel.
  const podstatne = vysledok.kroky.filter((k) => k.kind !== "wait" && k.kind !== "read");
  if (podstatne.length >= 2) {
    navrh = await zovseobecni(cfg, zadanie, vysledok.kroky);
    ponukniNavrh(navrh);
  }
}

function ponukniNavrh(s: Skill): void {
  panel.posli({
    t: "navrh",
    nazov: s.name,
    popis: s.popis,
    krokov: s.steps.length,
    params: s.params.map((p) => p.name),
  });
  povedz(`Mám návrh postupu „${s.name}“. Pozri sa naň v paneli a potvrď, či ho uložiť.`);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    info("Končím, zatváram prehliadač.");
    void relacia?.zavri().finally(() => process.exit(0));
  });
}

info("Agent je pripravený. Panel máš otvorený v prvej karte Chromu.");
stav();
