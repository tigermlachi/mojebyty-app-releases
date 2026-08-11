import type { Config } from "../config.js";
import { Skill, type Step } from "../skills/types.js";
import { struktura } from "./client.js";
import { popisKroku } from "../browser/actions.js";

type Navrh = {
  name: string;
  popis: string;
  frazy: string[];
  params: { name: string; popis: string; povinny: boolean }[];
  hodnoty: { krok: number; value: string }[];
  vynechaj: number[];
};

const SCHEMA = {
  type: "object",
  properties: {
    name: { type: "string" },
    popis: { type: "string" },
    frazy: { type: "array", items: { type: "string" } },
    params: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          popis: { type: "string" },
          povinny: { type: "boolean" },
        },
        required: ["name", "popis", "povinny"],
        additionalProperties: false,
      },
    },
    hodnoty: {
      type: "array",
      items: {
        type: "object",
        properties: { krok: { type: "number" }, value: { type: "string" } },
        required: ["krok", "value"],
        additionalProperties: false,
      },
    },
    vynechaj: { type: "array", items: { type: "number" } },
  },
  required: ["name", "popis", "frazy", "params", "hodnoty", "vynechaj"],
  additionalProperties: false,
} as const;

const SYSTEM = `Používateľ ti raz ukázal, ako v CRM ActiveWhere spraví nejaký úkon.
Tvojou úlohou je spraviť z toho postup, ktorý pôjde zopakovať aj s inými údajmi.

Postupuj takto:
1. Daj postupu krátky slovenský názov v neurčitku ("Založiť novú objednávku").
2. Napíš jednou vetou, čo robí.
3. Vymysli 2-4 vety, ktorými by ho používateľ mohol vyvolať hlasom.
4. Nájdi hodnoty, ktoré sa budú meniť pri každom spustení — mená zákazníkov,
   čísla, množstvá, dátumy, texty poznámok. Sprav z nich parametre a v poli
   "hodnoty" vráť pre daný krok text so zástupkou, napr. "{{zakaznik}}".
   Názvy parametrov: malé písmená bez diakritiky, bez medzier.
5. Hodnoty, ktoré sú súčasťou postupu a nemenia sa (napr. typ dokladu, ktorý
   je vždy rovnaký), nechaj tak — netreba z nich parameter.
6. Do "vynechaj" daj poradové čísla krokov, ktoré do postupu nepatria —
   zjavné preklepy, otvorenie a hneď zavretie tej istej obrazovky, kroky,
   ktoré používateľ vzápätí vrátil späť. Keď si nie si istý, krok nechaj.

Radšej menej parametrov než viac: parameter, ktorý sa v skutočnosti nikdy
nemení, znamená, že sa agent bude zbytočne pýtať.`;

/**
 * Z nahraného alebo odjazdeného sledu krokov spraví pomenovaný postup
 * s parametrami. Uloží sa až potom, čo ho používateľ v paneli potvrdí.
 */
export async function zovseobecni(
  cfg: Config,
  nazovOdPouzivatela: string,
  kroky: Step[],
): Promise<Skill> {
  const prehlad = kroky
    .map((s, i) => `${i}. ${popisKroku(s, s.value)}${s.zapisuje ? "  [zapisuje]" : ""}`)
    .join("\n");

  const navrh = await struktura<Navrh>({
    cfg,
    system: SYSTEM,
    maxTokens: 4000,
    schema: SCHEMA as unknown as Record<string, unknown>,
    sprava:
      `Používateľ nazval úkon: "${nazovOdPouzivatela}"\n\n` +
      `Zaznamenané kroky:\n${prehlad}`,
  });

  const vynechaj = new Set(navrh.vynechaj);
  const nahrady = new Map(navrh.hodnoty.map((h) => [h.krok, h.value]));

  const finalneKroky = kroky
    .map((s, i) => ({ s, i }))
    .filter(({ i }) => !vynechaj.has(i))
    .map(({ s, i }) => {
      const nahrada = nahrady.get(i);
      return nahrada === undefined ? s : { ...s, value: nahrada };
    });

  if (finalneKroky.length === 0) {
    throw new Error("Po vyčistení neostal ani jeden krok — postup sa uložiť nedá.");
  }

  return Skill.parse({
    name: navrh.name || nazovOdPouzivatela,
    popis: navrh.popis,
    frazy: navrh.frazy,
    params: navrh.params,
    steps: finalneKroky,
  });
}
