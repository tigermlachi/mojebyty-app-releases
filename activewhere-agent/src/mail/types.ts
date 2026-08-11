import { z } from "zod";

/** E-mail tak, ako ho agent potrebuje — bez ohľadu na to, odkiaľ prišiel. */
export const Sprava = z.object({
  id: z.string(),
  od: z.string(),
  odMeno: z.string().default(""),
  predmet: z.string(),
  telo: z.string(),
  prijate: z.string().default(() => new Date().toISOString()),
});
export type Sprava = z.infer<typeof Sprava>;

/**
 * Odkiaľ agent berie maily.
 *
 * Zámerne úzke rozhranie: čokoľvek, čo vie vrátiť zoznam nových správ a
 * označiť jednu za vybavenú, sa dá zapojiť. Dnes je za ním ručné vloženie
 * mailu do panela; Microsoft Graph alebo Outlook v prehliadači sa doplní
 * ako ďalšia implementácia bez zásahu do zvyšku agenta.
 */
export type MailZdroj = {
  nazov: string;
  /** Správy, ktoré agent ešte nevidel. */
  nove(): Promise<Sprava[]>;
  /** Zavolá sa po vybavení — nech tá istá správa nepríde druhýkrát. */
  vybavene(id: string): Promise<void>;
};

/** Jeden úkon, ktorý chce agent na základe mailu spraviť v ActiveWhere. */
export const Zamer = z.object({
  /** Naučený postup, alebo `null` keď to treba vyriešiť samostatným režimom. */
  postup: z.string().nullable(),
  params: z.array(z.object({ name: z.string(), value: z.string() })).default([]),
  /** Ľudský popis — presne toto čítaš pri schvaľovaní. */
  popis: z.string(),
  /** Zadanie pre samostatný režim (keď `postup` je null). */
  zadanie: z.string().default(""),
});
export type Zamer = z.infer<typeof Zamer>;

export const Plan = z.object({
  suhrn: z.string(),
  zamery: z.array(Zamer).default([]),
  /** Údaje, ktoré v maili chýbajú a bez ktorých sa úkon spraviť nedá. */
  chybaUdaj: z.array(z.string()).default([]),
  riziko: z.enum(["nizke", "stredne", "vysoke"]),
  odporucanie: z.enum(["vykonat", "opytat_sa", "ignorovat"]),
  dovod: z.string(),
});
export type Plan = z.infer<typeof Plan>;

export type PlanKuSchvaleniu = {
  id: number;
  sprava: Sprava;
  plan: Plan;
  /** Z Outlooku sa dá po vykonaní založiť koncept odpovede, z ručného vloženia nie. */
  zdroj: "rucne" | "outlook";
};
