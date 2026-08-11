import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse, stringify } from "yaml";
import { Skill } from "./types.js";
import { chyba, info } from "../log.js";

const DIR = resolve(process.cwd(), "skills");

/**
 * Naučené postupy sú obyčajné YAML súbory v priečinku `skills/`.
 * Dajú sa čítať očami, upraviť v editore aj poslať kolegovi.
 */
export class SkillStore {
  private skills = new Map<string, Skill>();

  load(): void {
    if (!existsSync(DIR)) {
      mkdirSync(DIR, { recursive: true });
      return;
    }
    this.skills.clear();
    for (const file of readdirSync(DIR)) {
      if (!file.endsWith(".yaml") && !file.endsWith(".yml")) continue;
      const cesta = join(DIR, file);
      try {
        const parsed = Skill.safeParse(parse(readFileSync(cesta, "utf8")));
        if (!parsed.success) {
          const prvy = parsed.error.issues[0];
          chyba(`${file}: ${prvy ? `${prvy.path.join(".")} — ${prvy.message}` : "zlý formát"}`);
          continue;
        }
        this.skills.set(parsed.data.name, parsed.data);
      } catch (e) {
        chyba(`${file} sa nedá prečítať: ${(e as Error).message}`);
      }
    }
    info(`Naučených postupov: ${this.skills.size}`);
  }

  all(): Skill[] {
    return [...this.skills.values()];
  }

  get(name: string): Skill | undefined {
    return this.skills.get(name);
  }

  save(skill: Skill): void {
    if (!existsSync(DIR)) mkdirSync(DIR, { recursive: true });
    this.skills.set(skill.name, skill);
    writeFileSync(join(DIR, `${bezpecnyNazov(skill.name)}.yaml`), stringify(skill), "utf8");
  }

  /** Zapíše, či posledné spustenie prešlo — nech vidno, ktorý postup je krehký. */
  zaznamenajVysledok(name: string, uspech: boolean): void {
    const skill = this.skills.get(name);
    if (!skill) return;
    if (uspech) skill.spustena += 1;
    else skill.zlyhala += 1;
    this.save(skill);
  }
}

function bezpecnyNazov(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "postup";
}
