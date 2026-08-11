import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import type { Level } from "./log.js";
import { chyba, info, onLog } from "./log.js";

const PANEL_DIR = join(dirname(fileURLToPath(import.meta.url)), "panel");

export type DoPanela =
  | { t: "log"; level: Level; text: string }
  | { t: "povedz"; text: string }
  | { t: "otazka"; id: number; otazka: string; detail: string }
  | { t: "stav"; nahrava: boolean; pracuje: boolean }
  | { t: "postupy"; polozky: { name: string; popis: string }[] }
  | { t: "navrh"; nazov: string; popis: string; krokov: number; params: string[] }
  | {
      /** Návrh úkonov z e-mailu, čaká na schválenie. */
      t: "plan";
      id: number;
      od: string;
      predmet: string;
      suhrn: string;
      zamery: { popis: string; postup: string | null }[];
      chybaUdaj: string[];
      riziko: "nizke" | "stredne" | "vysoke";
      odporucanie: "vykonat" | "opytat_sa" | "ignorovat";
      dovod: string;
    };

export type ZPanela =
  | { t: "veta"; text: string }
  | { t: "odpoved"; id: number; ano: boolean }
  | { t: "nahravaj"; nazov: string }
  | { t: "koniec-nahravania" }
  | { t: "uloz-navrh"; ulozit: boolean }
  | { t: "stop" }
  | { t: "postupy" }
  | { t: "mail"; od: string; predmet: string; telo: string }
  | { t: "plan-rozhodnutie"; id: number; schvalene: boolean };

const TYPY: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
};

/**
 * Malý server na localhoste: obsluhuje ovládací panel a drží s ním spojenie.
 *
 * Panel beží ako stránka v tom istom Chrome, ktorý riadi Playwright — vďaka
 * tomu má prístup k mikrofónu aj k hlasovému výstupu prehliadača, a Node
 * strana sa nemusí starať o zvuk vôbec.
 */
export class Panel {
  private wss: WebSocketServer | null = null;
  private klienti = new Set<WebSocket>();
  private handlers: ((msg: ZPanela) => void)[] = [];
  private cakajuce = new Map<number, (ano: boolean) => void>();
  private dalsieId = 1;

  constructor(private port: number) {
    onLog((level, text) => this.posli({ t: "log", level, text }));
  }

  async start(): Promise<void> {
    const http = createServer((req, res) => void this.subor(req, res));
    this.wss = new WebSocketServer({ server: http });

    this.wss.on("connection", (ws) => {
      this.klienti.add(ws);
      ws.on("close", () => this.klienti.delete(ws));
      ws.on("message", (raw) => {
        let msg: ZPanela;
        try {
          msg = JSON.parse(String(raw)) as ZPanela;
        } catch {
          return;
        }
        if (msg.t === "odpoved") {
          const vyriesit = this.cakajuce.get(msg.id);
          if (vyriesit) {
            this.cakajuce.delete(msg.id);
            vyriesit(msg.ano);
          }
          return;
        }
        for (const h of this.handlers) h(msg);
      });
    });

    await new Promise<void>((hotovo, zle) => {
      http.once("error", zle);
      http.listen(this.port, "127.0.0.1", () => {
        info(`Panel beží na http://127.0.0.1:${this.port}`);
        hotovo();
      });
    });
  }

  na(handler: (msg: ZPanela) => void): void {
    this.handlers.push(handler);
  }

  posli(msg: DoPanela): void {
    const text = JSON.stringify(msg);
    for (const ws of this.klienti) {
      if (ws.readyState === ws.OPEN) ws.send(text);
    }
  }

  /**
   * Opýta sa a počká na odpoveď z panela.
   *
   * Keď panel nikto neotvoril, radšej vrátime "nie" — mlčky niečo uložiť
   * alebo zmazať bez toho, aby si to videl, je horšie než neurobiť nič.
   */
  opytajSa(otazka: string, detail: string): Promise<boolean> {
    if (this.klienti.size === 0) {
      chyba(`Nemám sa koho opýtať (panel je zatvorený): ${otazka}`);
      return Promise.resolve(false);
    }
    const id = this.dalsieId++;
    this.posli({ t: "otazka", id, otazka, detail });
    return new Promise((vyries) => this.cakajuce.set(id, vyries));
  }

  private async subor(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const cesta = (req.url ?? "/").split("?")[0] ?? "/";
    const nazov = cesta === "/" ? "index.html" : normalize(cesta).replace(/^([/\\.])+/, "");
    try {
      const obsah = await readFile(join(PANEL_DIR, nazov));
      res.writeHead(200, {
        "content-type": TYPY[extname(nazov)] ?? "application/octet-stream",
        "cache-control": "no-store",
      });
      res.end(obsah);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Nenájdené");
    }
  }
}
