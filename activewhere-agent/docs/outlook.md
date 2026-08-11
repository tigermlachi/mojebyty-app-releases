# Napojenie na Outlook

Agent číta doručenú poštu cez **Microsoft Graph** — oficiálne rozhranie
Microsoftu. Aby sa k schránke dostal, treba raz zaregistrovať aplikáciu v Azure.
Je to na desať minút a robí sa to raz.

Ak nemáš prístup do Azure portálu, potrebuješ na to správcu IT. Pošli mu tento
súbor — nájde tu presne to, čo má nastaviť.

---

## 1. Zaregistruj aplikáciu

1. Choď na [portal.azure.com](https://portal.azure.com) → **Microsoft Entra ID**
   → **App registrations** → **New registration**.
2. **Name:** `ActiveWhere agent` (názov je len pre teba).
3. **Supported account types:** *Accounts in this organizational directory only*
   — stačí, keď je schránka firemná.
4. **Redirect URI** nechaj prázdne. Agent sa prihlasuje kódom, nie presmerovaním.
5. **Register**.

Na stránke aplikácie si opíš dve hodnoty:

| Čo | Kam to patrí v `config.json` |
|---|---|
| **Application (client) ID** | `mail.klientId` |
| **Directory (tenant) ID** | `mail.tenant` |

Do `mail.tenant` sa dá dať aj `organizations` — vtedy si účet vyberieš pri
prihlásení. Konkrétne tenant ID je presnejšie.

## 2. Povoľ prihlásenie kódom

**Authentication** → dole **Advanced settings** → *Allow public client flows*
prepni na **Yes** → **Save**.

Bez tohto kroku prihlásenie zlyhá s chybou o „public client“. Je to najčastejšia
príčina, prečo to na prvý raz nejde.

## 3. Nastav oprávnenia

**API permissions** → **Add a permission** → **Microsoft Graph** →
**Delegated permissions** → pridaj:

| Oprávnenie | Načo |
|---|---|
| `Mail.ReadWrite` | čítať doručenú poštu a zakladať koncepty odpovedí |
| `User.Read` | zistiť, pod ktorým účtom je agent prihlásený |
| `offline_access` | aby si kód nemusel zadávať každý deň |

Potom **Grant admin consent** (ak tam tlačidlo je — inak si súhlas odklikneš
sám pri prvom prihlásení).

> ⚠️ **`Mail.Send` nepridávaj.** Agent ho nepýta a pýtať nemá. Bez neho nemá
> technickú možnosť odoslať mail, aj keby sa o to pokúsil — vie len založiť
> koncept, ktorý odošleš ty z Outlooku. Je to jediná záruka, ktorá nezávisí od
> toho, či je model dobre inštruovaný.

## 4. Zapni to v agentovi

V `config.json`:

```json
"mail": {
  "povolene": true,
  "klientId": "sem-daj-application-client-id",
  "tenant": "sem-daj-directory-tenant-id",
  "kontrolaSekundy": 180,
  "maxNaDavku": 5,
  "stylZoOdoslanych": 25,
  "ignorovatOd": ["noreply", "no-reply", "donotreply", "mailer-daemon", "newsletter"]
}
```

Spusti `npm start`. V termináli sa objaví:

```
Prihlásenie do Outlooku:
  1. otvor https://microsoft.com/devicelogin
  2. zadaj kód ABCD-EFGH
```

Otvor, zadaj kód, prihlás sa. Prihlásenie sa uloží do `data/outlook-token.json`
a ďalej sa obnovuje samo — kód zadávaš len pri prvom spustení.

---

## Čo agent so schránkou robí a čo nie

**Robí:**

- Číta doručenú poštu a hľadá v nej požiadavky.
- Číta tvoje **odoslané** maily (raz za mesiac, `stylZoOdoslanych` kusov), aby
  sa naučil, ako píšeš. Do súboru `data/styl-pisania.json` sa ukladá len popis
  formy — oslovenie, dĺžka, zvyky — nie obsah obchodných prípadov.
- Zakladá **koncepty** odpovedí cez `createReply`, takže majú správneho
  adresáta a nadväzujú na pôvodné vlákno.

**Nerobí:**

- **Neodosiela maily.** Nemá na to oprávnenie.
- **Nič v schránke nemení** — neoznačuje za prečítané, nepresúva, nemaže.
  Že bol mail už posúdený, si drží u seba v `data/videne-maily.json`.
- **Nespracúva starú poštu.** Pri prvom spustení sa pozerá hodinu dozadu, nie
  cez celú históriu.
- **Nečíta rozosielky** od adries podľa `ignorovatOd` — tie preskočí bez čítania,
  takže sa ani nedostanú do modelu.

## Čo ide do Anthropic API

Text mailu, ktorý agent posudzuje, ide do modelu — inak by z neho návrh spraviť
nevedel. Keďže si zvolil sledovanie **celej doručenej pošty**, ide tam všetko,
čo prejde filtrom `ignorovatOd`.

Ak sa ti do schránky miešajú súkromné alebo dôverné maily, sú tri možnosti:

1. Rozšír `ignorovatOd` o adresy, ktoré agent nemá čítať.
2. Zmeň sledovanie na vyhradený priečinok — je to zmena na jednom mieste
   v `src/mail/zdroj-graph.ts` (`/me/mailFolders/inbox/` → `/me/mailFolders/{id}/`).
3. Zriaď osobitnú adresu na objednávky.

## Súbory, ktoré vzniknú

Všetko v priečinku `data/`, ktorý je v `.gitignore`:

| Súbor | Čo v ňom je |
|---|---|
| `outlook-token.json` | prihlásenie do schránky — **chráň ako heslo** |
| `videne-maily.json` | ktoré maily už agent posudzoval |
| `styl-pisania.json` | popis toho, ako píšeš |

## Keď to nejde

| Chyba | Príčina |
|---|---|
| `AADSTS7000218` alebo hláška o *public client* | nepovolil si *Allow public client flows* (krok 2) |
| `Graph 403` pri zakladaní konceptu | chýba `Mail.ReadWrite`, alebo nie je udelený súhlas |
| `Graph 401` po čase | vypršalo prihlásenie — zmaž `data/outlook-token.json` a prihlás sa znova |
| Nechodia žiadne maily | pozri `kontrolaSekundy`; pri prvom spustení sa berie len posledná hodina |
