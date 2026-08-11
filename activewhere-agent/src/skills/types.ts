import { z } from "zod";

/** Jeden spôsob, ako nájsť prvok na stránke. */
export const Candidate = z.union([
  z.object({ kind: z.literal("attr"), attr: z.string(), value: z.string() }),
  z.object({ kind: z.literal("role"), role: z.string(), name: z.string() }),
  z.object({ kind: z.literal("label"), value: z.string() }),
  z.object({ kind: z.literal("placeholder"), value: z.string() }),
  z.object({ kind: z.literal("text"), value: z.string() }),
  z.object({ kind: z.literal("css"), value: z.string() }),
]);
export type Candidate = z.infer<typeof Candidate>;

/**
 * Prvok, s ktorým krok pracuje. Ukladáme viacero ciest k nemu naraz — keď
 * ActiveWhere zmení vzhľad, prehrávanie skúša ďalšiu v poradí, a až keď
 * neprejde ani jedna, zavolá Claude, nech prvok nájde podľa `popis`.
 */
export const Target = z.object({
  candidates: z.array(Candidate).min(1),
  frame: z.object({ url: z.string(), name: z.string() }).nullable().default(null),
  popis: z.string(),
  tag: z.string().default(""),
  typ: z.string().default(""),
});
export type Target = z.infer<typeof Target>;

export const Step = z.object({
  kind: z.enum([
    "click",
    "fill",
    "select",
    "check",
    "uncheck",
    "press",
    "navigate",
    "wait",
    "read",
  ]),
  target: Target.nullable().default(null),
  /** Môže obsahovať zástupku, napr. "{{zakaznik}}". */
  value: z.string().optional(),
  key: z.string().optional(),
  url: z.string().optional(),
  ms: z.number().optional(),
  /** Kam si odložiť prečítanú hodnotu (len pri kind: "read"). */
  ulozAko: z.string().optional(),
  /** Krok niečo zapisuje alebo odosiela — pýtaj sa pred ním. */
  zapisuje: z.boolean().default(false),
  popis: z.string().default(""),
});
export type Step = z.infer<typeof Step>;

export const Param = z.object({
  name: z.string(),
  popis: z.string(),
  povinny: z.boolean().default(true),
});
export type Param = z.infer<typeof Param>;

export const Skill = z.object({
  name: z.string(),
  popis: z.string(),
  /** Vety, ktorými túto zručnosť zvykneš vyvolať. Pomáhajú pri rozpoznávaní. */
  frazy: z.array(z.string()).default([]),
  params: z.array(Param).default([]),
  steps: z.array(Step).min(1),
  vytvorene: z.string().default(() => new Date().toISOString()),
  /** Koľkokrát dobehla do konca a koľkokrát spadla — podklad pre dôveru. */
  spustena: z.number().default(0),
  zlyhala: z.number().default(0),
});
export type Skill = z.infer<typeof Skill>;

/** Doplní hodnoty parametrov do textu: "faktúra pre {{zakaznik}}". */
export function dosad(text: string, params: Record<string, string>): string {
  return text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (cele, kluc: string) => {
    const hodnota = params[kluc];
    if (hodnota === undefined) {
      throw new Error(`Chýba hodnota pre {{${kluc}}}`);
    }
    return hodnota;
  });
}

/** Názvy parametrov použité v postupe — kontrola, že nič nechýba. */
export function pouziteParametre(steps: Step[]): string[] {
  const najdene = new Set<string>();
  for (const step of steps) {
    for (const text of [step.value, step.url]) {
      if (!text) continue;
      for (const m of text.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
        if (m[1]) najdene.add(m[1]);
      }
    }
  }
  return [...najdene];
}
