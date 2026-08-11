import type { Config } from "../config.js";
import { info } from "../log.js";
import { GraphKlient } from "./graph.js";
import { cistyText } from "./styl.js";
import { VideneMaily } from "./videne.js";
import { Sprava, type MailZdroj } from "./types.js";

/**
 * Doručená pošta v Outlooku ako zdroj požiadaviek.
 *
 * Agent zo schránky len číta a zakladá koncepty. Nič neoznačuje za prečítané,
 * nepresúva ani nemaže — v Outlooku nájdeš všetko tak, ako si to nechal.
 * Že bol mail už posúdený, si drží lokálne v `data/videne-maily.json`.
 */
export function outlookZdroj(cfg: Config, graph: GraphKlient): MailZdroj & { graph: GraphKlient } {
  const videne = new VideneMaily(cfg.mail.videneSubor);

  return {
    nazov: "Outlook",
    graph,

    async nove(): Promise<Sprava[]> {
      const surove = await graph.doruceneOd(videne.odkedy(), cfg.mail.maxNaDavku * 4);
      const vysledok: Sprava[] = [];

      for (const m of surove.slice().reverse()) {
        if (videne.videl(m.id)) continue;

        const od = m.from?.emailAddress?.address ?? "";

        // Automatické rozosielky nemá zmysel čítať ani posielať do modelu.
        if (preskocit(od, cfg.mail.ignorovatOd)) {
          videne.zapis(m.id, m.receivedDateTime);
          continue;
        }
        if (m.isDraft) {
          videne.zapis(m.id, m.receivedDateTime);
          continue;
        }

        const telo = cistyText(m.body?.content ?? m.bodyPreview ?? "");
        if (telo.length < 10) {
          videne.zapis(m.id, m.receivedDateTime);
          continue;
        }

        vysledok.push(
          Sprava.parse({
            id: m.id,
            od: od || "neznamy@odosielatel",
            odMeno: m.from?.emailAddress?.name ?? "",
            predmet: m.subject ?? "(bez predmetu)",
            telo,
            prijate: m.receivedDateTime,
          }),
        );

        if (vysledok.length >= cfg.mail.maxNaDavku) break;
      }

      if (vysledok.length) info(`Nové maily na posúdenie: ${vysledok.length}`);
      return vysledok;
    },

    async vybavene(id: string): Promise<void> {
      // Značka je len u nás. V Outlooku sa nič nemení.
      videne.zapis(id, new Date().toISOString());
    },
  };
}

function preskocit(adresa: string, vzory: string[]): boolean {
  const dolu = adresa.toLowerCase();
  return vzory.some((v) => v && dolu.includes(v.toLowerCase()));
}
