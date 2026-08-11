import { loadConfig } from "./config.js";
import { Panel, type ZPanela } from "./server.js";
import { otvorRelaciu, type Relacia } from "./browser/session.js";
import { SkillStore } from "./skills/store.js";
import { Nahravanie } from "./skills/recorder.js";
import { spustiPostup } from "./skills/runner.js";
import { rozhodni } from "./brain/router.js";
import { samostatne } from "./brain/autopilot.js";
import { zovseobecni } from "./brain/generalize.js";
import { navrhniPlan } from "./mail/plan.js";
import { vykonajPlan } from "./mail/vykon.js";
import { GraphKlient } from "./mail/graph.js";
import { outlookZdroj } from "./mail/zdroj-graph.js";
import { nacitajStyl } from "./mail/styl.js";
import { navrhniOdpoved } from "./mail/odpoved.js";
import { Sprava, type PlanKuSchvaleniu } from "./mail/types.js";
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
/** Návrhy úkonov z mailov, ktoré čakajú na schválenie. */
const plany = new Map<number, PlanKuSchvaleniu>();
let dalsiePlanId = 1;

/** Napojenie na Outlook. Kým nie je v nastaveniach povolené, ostáva `null`. */
let outlook: ReturnType<typeof outlookZdroj> | null = null;
let stylPisania: Awaited<ReturnType<typeof nacitajStyl>> = null;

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

    case "mail":
      await spracujMail(msg);
      return;

    case "plan-rozhodnutie":
      await rozhodniOPlane(msg.id, msg.schvalene);
      return;

    case "odpoved":
      // Odpovede na otázky rieši priamo Panel.
      return;
  }
}

/**
 * Z e-mailu spraví návrh úkonov a pošle ho na schválenie.
 *
 * Samotné čítanie mailu nič v ActiveWhere nemení — agent len číta a navrhuje.
 * Vykoná sa až to, čo v paneli schváliš.
 */
async function spracujMail(vstup: { od: string; predmet: string; telo: string }): Promise<void> {
  if (pracuje) {
    povedz("Ešte pracujem. Mail mi pošli o chvíľu znova.");
    return;
  }
  pracuje = true;
  stav();
  try {
    await posudSpravu(
      Sprava.parse({
        id: `rucne-${Date.now()}`,
        od: vstup.od || "neznamy@odosielatel",
        predmet: vstup.predmet || "(bez predmetu)",
        telo: vstup.telo,
      }),
      "rucne",
    );
  } finally {
    pracuje = false;
    stav();
  }
}

async function posudSpravu(sprava: Sprava, zdroj: "rucne" | "outlook"): Promise<void> {
  info(`Čítam mail od ${sprava.od}: „${sprava.predmet}“`);
  const plan = await navrhniPlan(cfg, sprava, store.all());

  const id = dalsiePlanId++;
  plany.set(id, { id, sprava, plan, zdroj });

  panel.posli({
    t: "plan",
    id,
    od: sprava.od,
    predmet: sprava.predmet,
    suhrn: plan.suhrn,
    zamery: plan.zamery.map((z) => ({ popis: z.popis, postup: z.postup })),
    chybaUdaj: plan.chybaUdaj,
    riziko: plan.riziko,
    odporucanie: plan.odporucanie,
    dovod: plan.dovod,
  });

  if (plan.odporucanie === "ignorovat") {
    povedz(`Mail od ${sprava.od}: ${plan.suhrn} Nič si nepýta, takže nenavrhujem nič.`);
  } else if (plan.zamery.length === 0) {
    povedz(`Mail od ${sprava.od}: ${plan.suhrn} Konkrétny úkon z toho neviem poskladať.`);
  } else {
    povedz(
      `Mám návrh k mailu „${sprava.predmet}“: ${plan.zamery.length} úkonov, riziko ${plan.riziko}. ` +
        `Pozri si ho v paneli a schváľ.`,
    );
  }
}

async function rozhodniOPlane(id: number, schvalene: boolean): Promise<void> {
  const polozka = plany.get(id);
  if (!polozka) return;
  plany.delete(id);

  if (!schvalene) {
    info(`Plán k mailu „${polozka.sprava.predmet}“ si zamietol.`);
    povedz("Dobre, nerobím nič.");
    return;
  }
  if (!relacia) return;
  if (pracuje) {
    povedz("Ešte pracujem na predošlom, schválený plán skús o chvíľu znova.");
    return;
  }

  pracuje = true;
  zrusene = false;
  stav();
  try {
    const vysledok = await vykonajPlan({
      cfg,
      page: relacia.crm,
      store,
      polozka,
      potvrd,
    });
    for (const riadok of vysledok.riadky) info(riadok);
    povedz(
      vysledok.hotove === vysledok.celkom
        ? `Hotovo — spravil som všetkých ${vysledok.celkom} úkonov.`
        : `Spravil som ${vysledok.hotove} z ${vysledok.celkom}. Zvyšok nie, podrobnosti sú v denníku.`,
    );
    await pripravKoncept(polozka, vysledok.riadky);
  } finally {
    pracuje = false;
    stav();
  }
}

/**
 * Založí v Outlooku koncept odpovede zákazníkovi.
 *
 * Vzniká až po vykonaní úkonov, aby sa opieral o to, čo naozaj prešlo.
 * Agent nemá oprávnenie `Mail.Send`, takže odoslať ho technicky nevie —
 * koncept počká v Outlooku, kým ho prečítaš a pošleš sám.
 */
async function pripravKoncept(polozka: PlanKuSchvaleniu, vykonane: string[]): Promise<void> {
  if (polozka.zdroj !== "outlook" || !outlook) return;
  try {
    const odpoved = await navrhniOdpoved({
      cfg,
      sprava: polozka.sprava,
      styl: stylPisania,
      vykonane,
      chybaUdaj: polozka.plan.chybaUdaj,
    });
    await outlook.graph.konceptOdpovede(polozka.sprava.id, odpoved.text);
    hotovo(`Koncept odpovede pre ${polozka.sprava.od} čaká v Outlooku.`);
    info(`Návrh odpovede:\n${odpoved.text}`);
    if (odpoved.poznamka && odpoved.poznamka !== "netreba nič") {
      info(`Pred odoslaním over: ${odpoved.poznamka}`);
    }
    povedz("Koncept odpovede máš v Outlooku. Prečítaj si ho a odošli sám.");
  } catch (e) {
    chyba(`Koncept odpovede sa nepodarilo založiť: ${(e as Error).message}`);
  }
}

/**
 * Sleduje doručenú poštu a nové maily posiela na posúdenie.
 *
 * Kontroluje sa len vtedy, keď agent práve nič nerobí — inak by sa návrhy
 * miešali do rozrobenej práce.
 */
async function zapniOutlook(): Promise<void> {
  if (!cfg.mail.povolene) {
    info("Napojenie na Outlook je v nastaveniach vypnuté (mail.povolene = false).");
    return;
  }
  const graph = new GraphKlient(cfg);
  const kto = await graph.ktoSom();
  outlook = outlookZdroj(cfg, graph);
  info(`Outlook napojený${kto ? ` (${kto})` : ""}. Kontrola každých ${cfg.mail.kontrolaSekundy} s.`);

  stylPisania = await nacitajStyl(cfg, graph);

  const kolo = async (): Promise<void> => {
    if (pracuje || nahravanie.aktivne || !outlook) return;
    // Nezahlcovať sa: kým visia neschválené návrhy, nové maily počkajú.
    if (plany.size >= cfg.mail.maxNaDavku) return;
    try {
      for (const sprava of await outlook.nove()) {
        pracuje = true;
        stav();
        try {
          await posudSpravu(sprava, "outlook");
        } finally {
          await outlook.vybavene(sprava.id);
          pracuje = false;
          stav();
        }
      }
    } catch (e) {
      chyba(`Kontrola schránky zlyhala: ${(e as Error).message}`);
    }
  };

  await kolo();
  setInterval(() => void kolo(), cfg.mail.kontrolaSekundy * 1000);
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

// Až na koniec: keď sa Outlook nepodarí napojiť, ovládanie hlasom a písaním
// musí fungovať aj tak.
zapniOutlook().catch((e) => chyba(`Outlook sa nenapojil: ${(e as Error).message}`));
