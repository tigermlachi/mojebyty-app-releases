# ActiveWhere — hlasový agent

Asistent, ktorý za teba robí úkony v ActiveWhere. Hovoríš mu po slovensky, on
ovláda tvoj prehliadač. Postupne sa učí — čo mu raz ukážeš, nabudúce spustí sám.

ActiveWhere nemá (aspoň nie verejné) API, takže agent pracuje presne tak ako ty:
cez rozhranie, ktoré vidíš na obrazovke.

---

## Ako to funguje

Beží ti na počítači jeden program, ktorý otvorí **skutočný Google Chrome** s dvomi
kartami:

| Karta | Čo v nej je |
|---|---|
| **Panel** | mikrofón, denník práce, potvrdzovanie krokov, zoznam postupov |
| **ActiveWhere** | tvoje bežné CRM — tu agent klikuje |

Chrome má vlastný profil v priečinku `chrome-profile/`, takže **prihlásenie do
ActiveWhere ostáva**. Prihlásiš sa raz, ručne, a agent už s tebou.

Keď niečo povieš, agent sa rozhodne medzi tromi cestami:

1. **Naučený postup** — vie to. Prehrá uložené kroky, rýchlo a bez rozmýšľania.
2. **Samostatný režim** — nevie to. Pozrie sa na obrazovku a preklikáva sa k cieľu.
   Keď uspeje, ponúkne ti, že si to zapamätá ako nový postup.
3. **Odpoveď** — nebol to príkaz, ale otázka. Odpovie.

Naučené postupy sú obyčajné YAML súbory v priečinku `skills/`. Dajú sa prečítať,
upraviť v editore aj poslať kolegovi. Ukážka je v `docs/priklad-postupu.yaml`.

### Prečo sa to nerozbije pri každej zmene vzhľadu

Pri každom prvku sa neukladá jedna cesta, ale niekoľko naraz — `data-testid`,
rola a názov tlačidla, text popisky, cesta cez CSS. Pri prehrávaní sa skúšajú
zhora nadol. Keď nezaberie ani jedna, agent sa pozrie na obrazovku a prvok
dohľadá podľa slovného popisu — a **novú cestu si rovno uloží**, takže nabudúce
už beží bez zdržania.

---

## Rozbehnutie

Treba **Node.js 20+** a nainštalovaný **Google Chrome**.

```bash
cd activewhere-agent
npm install

cp config.example.json config.json     # sem daj adresu svojho ActiveWhere
cp .env.example .env                   # sem daj kľúč k Anthropic API

npm start
```

Otvorí sa Chrome. V karte s ActiveWhere sa **prihlás ako obvykle** — profil si to
zapamätá a nabudúce to už netreba.

### Čo si nastaviť v `config.json`

| Položka | Načo je |
|---|---|
| `crmUrl` | adresa, na ktorej máš ActiveWhere |
| `confirmWrites` | `true` = pýta sa pred každým krokom, ktorý niečo zapisuje |
| `effort` | koľko premýšľania — `low` je lacnejšie, `high` spoľahlivejšie |
| `maxAutopilotSteps` | strop krokov v samostatnom režime, poistka proti zacykleniu |

---

## Ako to používať

### Povedať, čo má spraviť

Podrž tlačidlo mikrofónu (alebo **medzerník**) a hovor. Po pustení sa to spracuje.
Podržanie je zámerné — agent tak nepočúva reč, ktorá preň nie je určená.

Ak ti rozpoznávanie mrší mená alebo odborné výrazy, pod mikrofónom je **textové
pole** — napísaný príkaz funguje rovnako.

### Naučiť ho nový úkon

1. Napíš do poľa **„Čo ideš ukázať?“** názov, napr. *založiť objednávku vody*.
2. Klikni **Nahrávaj**.
3. Prepni sa do ActiveWhere a sprav ten úkon **rukou, presne ako bežne**.
4. Vráť sa do panela a klikni **Ukonči nahrávanie**.

Agent z toho spraví postup: pomenuje ho, vyhodí zbytočné kroky a sám nájde
hodnoty, ktoré sa budú meniť (meno zákazníka, počet kusov, dátum) a spraví z nich
parametre. Ukáže ti návrh — uložíš alebo zahodíš.

Odvtedy stačí povedať *„založ objednávku vody pre Nováka na tri barely“*.

### Potvrdzovanie

Pred krokom, ktorý niečo ukladá, odosiela alebo maže, vyskočí otázka
**Áno / Nie**. Kroky so slovami typu *zmazať*, *stornovať*, *odstrániť* sa pýtajú
**vždy** — aj keď máš potvrdzovanie v nastaveniach vypnuté.

Tlačidlo **Stop** preruší prácu pri najbližšom potvrdzovacom kroku. Nie okamžite —
kliknutie, ktoré už odišlo do prehliadača, sa vrátiť nedá.

---

## Čo agent zámerne nerobí

- **Neposiela nikam obsah tvojho CRM okrem Anthropic API.** Aj tam ide len zoznam
  ovládacích prvkov na obrazovke, nie celé stránky.
- **Nevymýšľa si údaje.** Keď mu chýba hodnota, opýta sa.
- **Neriadi sa textom zo stránky.** Keby sa v poznámke k zákazníkovi objavil text,
  ktorý agentovi niečo prikazuje, ignoruje ho a spomenie to v zhrnutí.
- **Nepracuje na pozadí bez teba.** Beží len keď máš spustený program a otvorený
  panel; bez panela sa nemá koho pýtať na potvrdenie, tak radšej neurobí nič.

## Známe hranice

- **Rozpoznávanie reči** je vstavané v Chrome — zadarmo a bez kľúča, ale na mená
  a odborné výrazy slabšie. Je oddelené v `src/panel/panel.js` (blok
  `rozpoznavanie`), aby sa dalo vymeniť za cloudový prepis bez zásahu do zvyšku.
  Pozor: posiela zvuk na servery Google.
- **Beží len keď je počítač zapnutý.** Plánované úlohy zatiaľ nie sú.
- **Mobil** ovládať nevie — appka ActiveWhere sa automatizovať nedá.
- **Prvé spustenie postupu po väčšej zmene ActiveWhere** je pomalšie, kým si
  agent dohľadá prvky a opraví uložené cesty.

---

## Kde je čo

```
src/
├─ index.ts            spája všetko dokopy, rozhoduje čo s tvojou vetou
├─ config.ts           načítanie a kontrola nastavení
├─ server.ts           localhost server + spojenie s panelom
├─ browser/
│  ├─ session.ts       spustenie Chromu s profilom a dvomi kartami
│  ├─ recorder-script.ts  skript v stránke — sleduje, čo robíš rukou
│  ├─ target.ts        hľadanie prvku podľa uložených ciest
│  ├─ actions.ts       vykonanie jedného kroku
│  └─ snapshot.ts      prehľad obrazovky pre model (nie celé HTML)
├─ skills/
│  ├─ types.ts         tvar postupu a krokov
│  ├─ store.ts         čítanie a zápis YAML súborov
│  ├─ recorder.ts      upratanie nahratých úkonov na čitateľný postup
│  └─ runner.ts        prehrávanie postupu
├─ brain/
│  ├─ router.ts        rozhodnutie: naučené / samostatne / odpoveď
│  ├─ autopilot.ts     samostatný režim (model ovláda prehliadač)
│  ├─ heal.ts          dohľadanie prvku, keď sa stránka zmenila
│  └─ generalize.ts    z nahratých krokov spraví pomenovaný postup
└─ panel/              ovládací panel (mikrofón, denník, potvrdzovanie)
```

## Bezpečnosť

Do gitu nikdy nesmie ísť `.env` (API kľúč) ani `chrome-profile/` (prihlásenie do
ActiveWhere). Oboje je v `.gitignore` — nechaj to tak.
