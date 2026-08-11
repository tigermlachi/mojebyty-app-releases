import type { Locator, Page } from "playwright";

export type Prvok = {
  ref: string;
  role: string;
  nazov: string;
  hodnota?: string;
};

export type Snimka = {
  url: string;
  titulok: string;
  nadpisy: string[];
  prvky: Prvok[];
};

const MAX_PRVKOV = 120;

/**
 * Zoznam toho, čo je na obrazovke a s čím sa dá pracovať.
 *
 * Neposielame Claudovi celé HTML — pri CRM to býva stovky kilobajtov a väčšina
 * je obal. Namiesto toho každému ovládaciemu prvku priradíme značku (`ref`) a
 * pošleme len rolu, názov a hodnotu. Claude potom odpovedá značkou, ktorú si
 * vieme spätne premeniť na prvok na stránke.
 */
export async function snimka(page: Page): Promise<Snimka> {
  const prvky: Prvok[] = [];
  const nadpisy: string[] = [];

  for (const [index, frame] of page.frames().entries()) {
    if (frame.isDetached()) continue;
    try {
      const cast = await frame.evaluate(zozbierajVStranke, index);
      prvky.push(...cast.prvky);
      if (index === 0) nadpisy.push(...cast.nadpisy);
    } catch {
      // Rámec sa medzitým prekreslil alebo je z cudzej domény — preskočíme ho.
    }
    if (prvky.length >= MAX_PRVKOV) break;
  }

  return {
    url: page.url(),
    titulok: await page.title().catch(() => ""),
    nadpisy: nadpisy.slice(0, 12),
    prvky: prvky.slice(0, MAX_PRVKOV),
  };
}

/** Premení značku zo snímky späť na prvok na stránke. */
export function podlaRef(page: Page, ref: string): Locator | null {
  const m = /^f(\d+)e\d+$/.exec(ref);
  if (!m || m[1] === undefined) return null;
  const frame = page.frames()[Number(m[1])];
  if (!frame || frame.isDetached()) return null;
  return frame.locator(`[data-aw-ref="${ref}"]`).first();
}

export function naText(s: Snimka): string {
  const riadky = [
    `Adresa: ${s.url}`,
    `Titulok: ${s.titulok}`,
    s.nadpisy.length ? `Nadpisy: ${s.nadpisy.join(" | ")}` : "",
    "",
    "Ovládacie prvky na obrazovke:",
    ...s.prvky.map(
      (p) =>
        `  ${p.ref}  ${p.role}  "${p.nazov}"` +
        (p.hodnota ? `  (teraz: "${p.hodnota}")` : ""),
    ),
  ];
  return riadky.filter((r) => r !== "").join("\n");
}

/** Beží v prehliadači, nie v Node — nesmie siahať na nič zvonku. */
function zozbierajVStranke(frameIndex: number): { prvky: Prvok[]; nadpisy: string[] } {
  const VYBER =
    'a[href],button,input,select,textarea,[role],[contenteditable="true"],[onclick],summary';

  const clean = (s: string | null | undefined) =>
    (s || "").replace(/\s+/g, " ").trim().slice(0, 100);

  const viditelny = (el: Element) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== "hidden" && st.display !== "none" && Number(st.opacity) > 0.05;
  };

  const rola = (el: Element) => {
    const explicit = el.getAttribute("role");
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "button" || tag === "summary") return "button";
    if (tag === "select") return "combobox";
    if (tag === "textarea") return "textbox";
    if (tag === "input") {
      const t = (el.getAttribute("type") || "text").toLowerCase();
      return { checkbox: "checkbox", radio: "radio", submit: "button", button: "button" }[t] ?? "textbox";
    }
    return "prvok";
  };

  const nazov = (el: Element) => {
    const aria = el.getAttribute("aria-label");
    if (aria) return clean(aria);
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (lbl) return clean(lbl.textContent);
    }
    const wrap = el.closest("label");
    if (wrap) return clean(wrap.textContent);
    const ph = el.getAttribute("placeholder");
    if (ph) return clean(ph);
    const t = clean(el.textContent);
    if (t) return t;
    return clean(el.getAttribute("title") || el.getAttribute("name") || "");
  };

  // Značky z minulej snímky zahodíme, nech sa čísla neopakujú.
  for (const stary of document.querySelectorAll("[data-aw-ref]")) {
    stary.removeAttribute("data-aw-ref");
  }

  const prvky: Prvok[] = [];
  let poradie = 0;
  for (const el of document.querySelectorAll(VYBER)) {
    if (!viditelny(el)) continue;
    const ref = `f${frameIndex}e${poradie++}`;
    el.setAttribute("data-aw-ref", ref);
    const hodnota =
      el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement
        ? clean(el.value)
        : "";
    const zapis: Prvok = { ref, role: rola(el), nazov: nazov(el) };
    if (hodnota) zapis.hodnota = hodnota;
    prvky.push(zapis);
    if (prvky.length >= 200) break;
  }

  const nadpisy = [...document.querySelectorAll("h1,h2,legend")]
    .filter(viditelny)
    .map((h) => clean(h.textContent))
    .filter(Boolean);

  return { prvky, nadpisy };
}
