export type Level = "info" | "krok" | "chyba" | "ok";

type Sink = (level: Level, text: string) => void;

const sinks: Sink[] = [];

/** Panel sa prihlási sem, aby videl to isté čo terminál. */
export function onLog(sink: Sink): void {
  sinks.push(sink);
}

const PREFIX: Record<Level, string> = {
  info: "·",
  krok: "→",
  chyba: "✗",
  ok: "✓",
};

export function log(level: Level, text: string): void {
  const time = new Date().toLocaleTimeString("sk-SK");
  console.log(`${time} ${PREFIX[level]} ${text}`);
  for (const sink of sinks) sink(level, text);
}

export const info = (t: string) => log("info", t);
export const krok = (t: string) => log("krok", t);
export const chyba = (t: string) => log("chyba", t);
export const hotovo = (t: string) => log("ok", t);
