import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { chyba } from "../log.js";

const MAX = 2000;

/**
 * Pamätá si, ktoré maily už agent posudzoval.
 *
 * Vedie sa lokálne, nie v Outlooku — agent tak nemusí nič v tvojej schránke
 * meniť. Nič neoznačuje za prečítané ani nepresúva; ty v Outlooku nájdeš
 * všetko tak, ako si to nechal.
 */
export class VideneMaily {
  private ids = new Set<string>();
  private naposledy = "";
  private cesta: string;

  constructor(subor: string) {
    this.cesta = resolve(process.cwd(), subor);
    this.nacitaj();
  }

  private nacitaj(): void {
    if (!existsSync(this.cesta)) return;
    try {
      const data = JSON.parse(readFileSync(this.cesta, "utf8")) as {
        ids?: string[];
        naposledy?: string;
      };
      this.ids = new Set(data.ids ?? []);
      this.naposledy = data.naposledy ?? "";
    } catch (e) {
      chyba(`Zoznam videných mailov sa nedá prečítať, začínam odznova: ${(e as Error).message}`);
    }
  }

  private uloz(): void {
    mkdirSync(dirname(this.cesta), { recursive: true });
    // Zoznam necháme rásť len po strop — staršie maily aj tak z filtra vypadnú
    // podľa dátumu, tak ich netreba držať navždy.
    const ids = [...this.ids].slice(-MAX);
    this.ids = new Set(ids);
    writeFileSync(this.cesta, JSON.stringify({ ids, naposledy: this.naposledy }, null, 2), "utf8");
  }

  videl(id: string): boolean {
    return this.ids.has(id);
  }

  /**
   * Odkedy sa pýtať na nové maily. Pri prvom spustení sa vracia „pred hodinou“,
   * aby agent hneď po zapnutí nezačal preberať celú históriu schránky.
   */
  odkedy(): string {
    if (this.naposledy) return this.naposledy;
    return new Date(Date.now() - 60 * 60 * 1000).toISOString();
  }

  zapis(id: string, prijate: string): void {
    this.ids.add(id);
    // O sekundu neskôr, nech ten istý mail nechodí dokola cez `gt` filter.
    if (prijate > this.naposledy) {
      this.naposledy = new Date(new Date(prijate).getTime() + 1000).toISOString();
    }
    this.uloz();
  }
}
