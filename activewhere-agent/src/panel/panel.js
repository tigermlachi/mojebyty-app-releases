// Ovládací panel. Beží ako obyčajná stránka v tom istom Chrome, ktorý riadi
// agent — vďaka tomu má mikrofón aj hlasový výstup priamo od prehliadača.
//
// Rozpoznávanie reči je zámerne v samostatnom module (`rozpoznavanie`), aby sa
// dalo neskôr vymeniť za presnejší cloudový prepis bez zásahu do zvyšku.

const $ = (id) => document.getElementById(id);

const spojenie = $("spojenie");
const mic = $("mic");
const prepis = $("prepis");
const dennik = $("denník");
const postupy = $("postupy");
const navrhBox = $("navrh");
const otazkaBox = $("otazka");
const ukonci = $("ukonci");
const nahraj = $("nahraj");

let ws = null;
let cakajucaOtazka = null;

// ── Spojenie s agentom ───────────────────────────────────────────────────────

function pripoj() {
  ws = new WebSocket(`ws://${location.host}`);

  ws.onopen = () => {
    spojenie.textContent = "spojené";
    spojenie.className = "odznak odznak--dobre";
    posli({ t: "postupy" });
  };

  ws.onclose = () => {
    spojenie.textContent = "odpojené";
    spojenie.className = "odznak odznak--zle";
    setTimeout(pripoj, 1500);
  };

  ws.onmessage = (e) => prijmi(JSON.parse(e.data));
}

function posli(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function prijmi(msg) {
  switch (msg.t) {
    case "log":
      zapis(msg.level, msg.text);
      break;
    case "povedz":
      zapis("ok", msg.text);
      if ($("hlas").checked) precitaj(msg.text);
      break;
    case "otazka":
      zobrazOtazku(msg);
      break;
    case "stav":
      ukonci.hidden = !msg.nahrava;
      nahraj.hidden = msg.nahrava;
      mic.disabled = msg.pracuje;
      break;
    case "postupy":
      vypisPostupy(msg.polozky);
      break;
    case "navrh":
      zobrazNavrh(msg);
      break;
    case "plan":
      zobrazPlan(msg);
      break;
  }
}

function zapis(level, text) {
  const li = document.createElement("li");
  li.className = level;
  li.textContent = text;
  dennik.append(li);
  while (dennik.children.length > 300) dennik.firstChild.remove();
  dennik.scrollTop = dennik.scrollHeight;
}

// ── Rozpoznávanie reči ───────────────────────────────────────────────────────
// Vstavané v prehliadači: zadarmo, bez kľúča, podporuje sk-SK. Presnosť na
// odborné výrazy a mená je slabšia — keď začne prekážať, vymení sa tu.

const rozpoznavanie = (() => {
  const Api = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Api) return null;

  const r = new Api();
  r.lang = "sk-SK";
  r.continuous = false;
  r.interimResults = true;
  r.maxAlternatives = 1;
  return r;
})();

let pocuva = false;

if (!rozpoznavanie) {
  mic.disabled = true;
  mic.querySelector(".mic__text").textContent = "Mikrofón nedostupný — píš dole";
  zapis("chyba", "Tento prehliadač nevie rozpoznávať reč. Použi skutočný Google Chrome.");
} else {
  rozpoznavanie.onresult = (e) => {
    let hotovy = "";
    let rozpracovany = "";
    for (const vysledok of e.results) {
      if (vysledok.isFinal) hotovy += vysledok[0].transcript;
      else rozpracovany += vysledok[0].transcript;
    }
    prepis.textContent = hotovy || rozpracovany;
    if (hotovy.trim()) posli({ t: "veta", text: hotovy.trim() });
  };

  rozpoznavanie.onerror = (e) => {
    if (e.error !== "aborted" && e.error !== "no-speech") {
      zapis("chyba", `Mikrofón: ${e.error}`);
    }
  };

  rozpoznavanie.onend = () => {
    pocuva = false;
    mic.setAttribute("aria-pressed", "false");
    mic.querySelector(".mic__text").textContent = "Podrž a hovor";
  };

  const spusti = () => {
    if (pocuva) return;
    pocuva = true;
    prepis.textContent = "";
    mic.setAttribute("aria-pressed", "true");
    mic.querySelector(".mic__text").textContent = "Počúvam…";
    try {
      rozpoznavanie.start();
    } catch {
      // Chrome hlási chybu, keď sa štartuje dvakrát po sebe — nevadí.
    }
  };

  const zastav = () => rozpoznavanie.stop();

  // Podržanie tlačidla je spoľahlivejšie než prepínanie: vieš presne, kedy
  // agent počúva, a nechytá reč, ktorá preň nie je určená.
  mic.addEventListener("pointerdown", spusti);
  mic.addEventListener("pointerup", zastav);
  mic.addEventListener("pointerleave", () => pocuva && zastav());

  // Medzerník ako klávesová skratka, keď máš ruky na klávesnici.
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.repeat && e.target === document.body) {
      e.preventDefault();
      spusti();
    }
  });
  document.addEventListener("keyup", (e) => {
    if (e.code === "Space" && pocuva) zastav();
  });
}

// ── Hlasový výstup ───────────────────────────────────────────────────────────

function precitaj(text) {
  if (!("speechSynthesis" in window)) return;
  speechSynthesis.cancel();
  const veta = new SpeechSynthesisUtterance(text);
  veta.lang = "sk-SK";
  const slovensky = speechSynthesis.getVoices().find((h) => h.lang.startsWith("sk"));
  if (slovensky) veta.voice = slovensky;
  speechSynthesis.speak(veta);
}

// ── Potvrdzovanie krokov ─────────────────────────────────────────────────────

function zobrazOtazku(msg) {
  cakajucaOtazka = msg.id;
  $("otazka-text").textContent = msg.otazka;
  $("otazka-detail").textContent = msg.detail;
  otazkaBox.hidden = false;
  $("ano").focus();
  if ($("hlas").checked) precitaj(msg.otazka);
}

function odpovedz(ano) {
  if (cakajucaOtazka === null) return;
  posli({ t: "odpoved", id: cakajucaOtazka, ano });
  cakajucaOtazka = null;
  otazkaBox.hidden = true;
}

$("ano").addEventListener("click", () => odpovedz(true));
$("nie").addEventListener("click", () => odpovedz(false));
document.addEventListener("keydown", (e) => {
  if (!otazkaBox.hidden && e.key === "Escape") odpovedz(false);
});

// ── Postupy a návrhy ─────────────────────────────────────────────────────────

function vypisPostupy(polozky) {
  postupy.replaceChildren();
  if (polozky.length === 0) {
    const li = document.createElement("li");
    li.innerHTML = "<span>Zatiaľ žiadne. Nahraj prvý úkon vyššie.</span>";
    postupy.append(li);
    return;
  }
  for (const p of polozky) {
    const li = document.createElement("li");
    const nazov = document.createElement("strong");
    nazov.textContent = p.name;
    const popis = document.createElement("span");
    popis.textContent = p.popis;
    li.append(nazov, popis);
    postupy.append(li);
  }
}

function zobrazNavrh(msg) {
  navrhBox.replaceChildren();
  navrhBox.hidden = false;

  const nadpis = document.createElement("strong");
  nadpis.textContent = msg.nazov;

  const popis = document.createElement("p");
  popis.className = "napoveda";
  popis.textContent =
    `${msg.popis} — ${msg.krokov} krokov` +
    (msg.params.length ? `, parametre: ${msg.params.join(", ")}` : ", bez parametrov");

  const riadok = document.createElement("div");
  riadok.className = "riadok riadok--koniec";

  const zahod = document.createElement("button");
  zahod.className = "tlacidlo tlacidlo--tiche";
  zahod.textContent = "Zahodiť";
  zahod.onclick = () => {
    posli({ t: "uloz-navrh", ulozit: false });
    navrhBox.hidden = true;
  };

  const uloz = document.createElement("button");
  uloz.className = "tlacidlo tlacidlo--hlavne";
  uloz.textContent = "Uložiť postup";
  uloz.onclick = () => {
    posli({ t: "uloz-navrh", ulozit: true });
    navrhBox.hidden = true;
    posli({ t: "postupy" });
  };

  riadok.append(zahod, uloz);
  navrhBox.append(nadpis, popis, riadok);
}

// ── Návrh úkonov z e-mailu ───────────────────────────────────────────────────

const RIZIKO_TEXT = { nizke: "nízke riziko", stredne: "stredné riziko", vysoke: "VYSOKÉ RIZIKO" };
const ODPORUCANIE_TEXT = {
  vykonat: "agent odporúča vykonať",
  opytat_sa: "agent si nie je istý",
  ignorovat: "agent odporúča nechať tak",
};

function zobrazPlan(msg) {
  const karta = document.createElement("article");
  karta.className = `plan plan--${msg.riziko}`;

  const nadpis = document.createElement("h3");
  nadpis.textContent = msg.predmet;

  const odKoho = document.createElement("p");
  odKoho.className = "napoveda napoveda--tesna";
  odKoho.textContent = `od ${msg.od}`;

  const stitky = document.createElement("p");
  const riziko = document.createElement("span");
  riziko.className = "stitok";
  riziko.textContent = RIZIKO_TEXT[msg.riziko] ?? msg.riziko;
  const odporucanie = document.createElement("span");
  odporucanie.className = "stitok";
  odporucanie.textContent = ODPORUCANIE_TEXT[msg.odporucanie] ?? msg.odporucanie;
  stitky.append(riziko, odporucanie);

  const suhrn = document.createElement("p");
  suhrn.textContent = msg.suhrn;

  karta.append(nadpis, odKoho, stitky, suhrn);

  if (msg.zamery.length) {
    const zoznam = document.createElement("ol");
    for (const z of msg.zamery) {
      const li = document.createElement("li");
      li.textContent = z.popis;
      const znacka = document.createElement("span");
      znacka.className = "postup-znacka";
      znacka.textContent = z.postup ? ` (naučený postup: ${z.postup})` : " (bez postupu — vyrieši sa naživo)";
      li.append(znacka);
      zoznam.append(li);
    }
    karta.append(zoznam);
  }

  if (msg.chybaUdaj.length) {
    const chybajuce = document.createElement("p");
    chybajuce.className = "chyba-udaj";
    chybajuce.textContent = `V maili chýba: ${msg.chybaUdaj.join(", ")}`;
    karta.append(chybajuce);
  }

  if (msg.dovod) {
    const dovod = document.createElement("p");
    dovod.className = "napoveda";
    dovod.textContent = msg.dovod;
    karta.append(dovod);
  }

  const riadok = document.createElement("div");
  riadok.className = "riadok riadok--koniec";

  const zamietni = document.createElement("button");
  zamietni.className = "tlacidlo tlacidlo--tiche";
  zamietni.textContent = "Zamietnuť";
  zamietni.onclick = () => {
    posli({ t: "plan-rozhodnutie", id: msg.id, schvalene: false });
    karta.remove();
  };
  riadok.append(zamietni);

  // Keď z mailu nevyšiel žiadny úkon, nie je čo schvaľovať — ostáva len
  // zamietnutie, nech sa nedá omylom odklepnúť prázdny plán.
  if (msg.zamery.length) {
    const schval = document.createElement("button");
    schval.className = "tlacidlo tlacidlo--hlavne";
    schval.textContent = `Schváliť a vykonať (${msg.zamery.length})`;
    schval.onclick = () => {
      posli({ t: "plan-rozhodnutie", id: msg.id, schvalene: true });
      karta.remove();
    };
    riadok.append(schval);
  }

  karta.append(riadok);
  $("plany").prepend(karta);
}

// ── Ovládacie prvky ──────────────────────────────────────────────────────────

// Písané zadanie je rovnocenné s hlasom — ide tou istou cestou. Pri menách
// zákazníkov a číslach býva spoľahlivejšie, tak nech sa dá pohodlne opakovať.
const historia = [];
let vHistorii = -1;

const pisanie = $("pisanie");
const textPole = $("text");

pisanie.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = textPole.value.trim();
  if (!text) return;
  posli({ t: "veta", text });
  zapis("info", `› ${text}`);
  if (historia[0] !== text) historia.unshift(text);
  vHistorii = -1;
  textPole.value = "";
});

textPole.addEventListener("keydown", (e) => {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  if (historia.length === 0) return;
  e.preventDefault();
  vHistorii =
    e.key === "ArrowUp"
      ? Math.min(vHistorii + 1, historia.length - 1)
      : Math.max(vHistorii - 1, -1);
  textPole.value = vHistorii === -1 ? "" : historia[vHistorii];
  textPole.setSelectionRange(textPole.value.length, textPole.value.length);
});

$("mail").addEventListener("submit", (e) => {
  e.preventDefault();
  const telo = $("mail-telo").value.trim();
  if (!telo) {
    $("mail-telo").focus();
    return;
  }
  posli({
    t: "mail",
    od: $("mail-od").value.trim(),
    predmet: $("mail-predmet").value.trim(),
    telo,
  });
  zapis("info", "› e-mail poslaný na posúdenie");
});

$("nahravanie").addEventListener("submit", (e) => {
  e.preventDefault();
  const pole = $("nazov-postupu");
  const nazov = pole.value.trim();
  if (!nazov) {
    pole.focus();
    return;
  }
  posli({ t: "nahravaj", nazov });
});

ukonci.addEventListener("click", () => {
  posli({ t: "koniec-nahravania" });
  $("nazov-postupu").value = "";
});

$("stop").addEventListener("click", () => {
  posli({ t: "stop" });
  speechSynthesis.cancel();
});

$("obnov").addEventListener("click", () => posli({ t: "postupy" }));

pripoj();
