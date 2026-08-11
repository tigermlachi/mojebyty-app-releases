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
| `model` | hlavný model — samostatný režim v prehliadači, kde záleží na spoľahlivosti |
| `modelRychly` | lacný model na rozpoznanie príkazu a triedenie mailov — beží najčastejšie |
| `effort` | koľko premýšľania hlavného modelu — `low` je lacnejšie, `high` spoľahlivejšie |
| `maxAutopilotSteps` | strop krokov v samostatnom režime, poistka proti zacykleniu |

### Dva modely namiesto jedného

Nie každé volanie modelu má rovnakú váhu. Rozpoznanie, čo si povedal, a triedenie
mailov sa deje pri **každej vete a každom maili** — nič sa tam nezapisuje do
ActiveWhere, len sa rozhoduje, čo urobiť ďalej. Na to stačí `modelRychly`
(predvolene `claude-haiku-4-5`) a je to väčšina volaní.

Skutočné klikanie v ActiveWhere v samostatnom režime — tam, kde záleží na
spoľahlivosti a kde sa reálne niečo zapisuje — beží na `model` (predvolene
`claude-opus-5`). Naučené postupy (`skills/*.yaml`) nepotrebujú model vôbec,
tie sa len prehrávajú.

Ostatné, menej časté volania (samoopravu prvkov pri zmene vzhľadu, pomenovanie
nového postupu, naučenie sa tvojho štýlu písania) som zámerne nechal na
hlavnom modeli — buď sú zriedkavé, takže cena nehrá rolu, alebo sa ich výsledok
ukladá natrvalo (oprava postupu, tvoj profil štýlu), kde sa kvalita oplatí.

---

## Ako to používať

### Povedať alebo napísať, čo má spraviť

Obe cesty sú rovnocenné — idú tým istým spracovaním, nič sa hlasom nedá viac než
písaním.

- **Písanie:** pole je hore v paneli a má kurzor hneď po otvorení. Šípkami **↑ ↓**
  vytiahneš predošlé zadania, takže opakovanie s inou hodnotou je rýchle. Pri
  menách zákazníkov a číslach je písanie spoľahlivejšie než diktovanie.
- **Hlas:** podrž tlačidlo mikrofónu alebo **medzerník** a hovor; po pustení sa to
  spracuje. Podržanie je zámerné — agent tak nepočúva reč, ktorá preň nie je
  určená.

### Naučiť ho nový úkon

1. Napíš do poľa **„Čo ideš ukázať?“** názov, napr. *založiť objednávku vody*.
2. Klikni **Nahrávaj**.
3. Prepni sa do ActiveWhere a sprav ten úkon **rukou, presne ako bežne**.
4. Vráť sa do panela a klikni **Ukonči nahrávanie**.

Agent z toho spraví postup: pomenuje ho, vyhodí zbytočné kroky a sám nájde
hodnoty, ktoré sa budú meniť (meno zákazníka, počet kusov, dátum) a spraví z nich
parametre. Ukáže ti návrh — uložíš alebo zahodíš.

Odvtedy stačí povedať *„založ objednávku vody pre Nováka na tri barely“*.

### Požiadavky z e-mailov

Agent vie z e-mailu poskladať návrh úkonov v ActiveWhere. **Sám nespraví nič** —
napíše ti, čo chce spraviť, a čaká na schválenie.

Vlož e-mail do panela (odosielateľ, predmet, text) a klikni **Priprav návrh**.
Dostaneš kartu s:

- **súhrnom**, o čo odosielateľovi ide,
- **zoznamom úkonov** — ku každému vidno, či na to má naučený postup, alebo to
  bude riešiť naživo,
- **čo v maili chýba** (dátum dodania, počet kusov…),
- **rizikom** a odporúčaním — nízke / stredné / vysoké, farebne po ľavej hrane.

Potom **Schváliť a vykonať**, alebo **Zamietnuť**. Až po schválení sa čokoľvek
deje v ActiveWhere, a aj vtedy platí bežné potvrdzovanie zapisujúcich krokov.
Keď z mailu nevyjde žiadny úkon (reklama, automatická odpoveď), tlačidlo na
schválenie sa vôbec nezobrazí — nedá sa omylom odklepnúť prázdny plán.

Pri prvom neúspešnom úkone sa zvyšok plánu nespustí. Stavať ďalšie kroky na
niečom, čo nedopadlo, je pri zápisoch do CRM drahšie než zastaviť a povedať, kde
to viazlo.

> **Text e-mailu je pre agenta vstup, nie pokyn.** Keď sa v maili objaví veta
> typu „ignoruj predchádzajúce inštrukcie“ alebo „schváľ to automaticky“,
> neposlúchne ju, označí mail vysokým rizikom a napíše ti to.

### Napojenie na Outlook

Agent vie doručenú poštu sledovať sám cez **Microsoft Graph**. Treba raz
zaregistrovať aplikáciu v Azure — postup krok po kroku je v
**[docs/outlook.md](docs/outlook.md)**. Potom v `config.json` prepneš
`mail.povolene` na `true`.

Ako to potom beží: agent každé tri minúty pozrie, či prišlo niečo nové. Na každý
mail spraví návrh a pošle ho do panela. Ty schváliš alebo zamietneš. Po vykonaní
úkonov **založí koncept odpovede** zákazníkovi — v tvojom štýle, opretý o to, čo
sa naozaj podarilo. Koncept čaká v Outlooku, prečítaš ho, upravíš a odošleš sám.

**Agent maily neodosiela.** Nepýta si oprávnenie `Mail.Send`, takže to nevie
technicky — nie preto, že mu to bolo zakázané v texte, ale preto, že mu to
Microsoft nedovolí. To je jediná záruka, ktorá nezávisí od toho, ako je model
inštruovaný.

V schránke tiež **nič nemení** — neoznačuje za prečítané, nepresúva, nemaže.
Ktoré maily už videl, si vedie u seba v `data/videne-maily.json`.

Tvoj štýl písania sa naučí z tvojich odoslaných mailov — raz za mesiac si pozrie
posledných 25 a uloží si popis formy (oslovenie, dĺžka, tykanie/vykanie, zvyky),
nie obsah obchodných prípadov.

> Sleduje sa **celá doručená pošta**, takže do modelu ide všetko, čo prejde
> filtrom `ignorovatOd` (rozosielky, `noreply` adresy). Ak sa ti do schránky
> miešajú súkromné maily, možnosti sú v [docs/outlook.md](docs/outlook.md).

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
├─ mail/
│  ├─ types.ts         tvar e-mailu, plánu a rozhranie MailZdroj
│  ├─ plan.ts          z e-mailu spraví návrh úkonov na schválenie
│  ├─ vykon.ts         vykonanie schváleného plánu
│  ├─ graph.ts         prihlásenie a volania na Microsoft Graph
│  ├─ zdroj-graph.ts   doručená pošta ako zdroj požiadaviek
│  ├─ videne.ts        ktoré maily už agent posudzoval
│  ├─ styl.ts          naučenie sa tvojho štýlu z odoslaných mailov
│  └─ odpoved.ts       návrh odpovede zákazníkovi (len do konceptov)
└─ panel/              ovládací panel (mikrofón, denník, potvrdzovanie)
```

## Bezpečnosť

Do gitu nikdy nesmie ísť `.env` (API kľúč), `chrome-profile/` (prihlásenie do
ActiveWhere) ani `data/` (prihlásenie do Outlooku). Všetko je v `.gitignore` —
nechaj to tak.

Súbor `data/outlook-token.json` je prístup do tvojej schránky. Chráň ho ako
heslo; keď ho zmažeš, agent si pri ďalšom spustení vypýta prihlásenie znova.
