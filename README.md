# Moje byty — verzie aplikácie

Tento repozitár slúži **len na rozdeľovanie aplikácie do telefónov**.
Zdrojový kód appky tu nie je — ten ostáva mimo.

Aplikácia Moje byty sa nedistribuuje cez Obchod Play, preto si
aktualizácie rieši sama. Pri každom spustení sa pozrie na súbor
`update.json` v tomto repozitári, a ak je tam vyššie číslo zostavenia,
než má nainštalované, ponúkne stiahnutie novej verzie.

## Ako to funguje

| Súbor | Načo je |
|---|---|
| `update.json` | Číslo najnovšieho zostavenia, odkaz na APK a popis zmien |
| `MojeByty.apk` | Samotná aplikácia, ktorú si telefóny sťahujú |

Repozitár drží vždy len **poslednú** verziu — pri každom vydaní sa história
nahradí jediným commitom, aby sa doň nekopili staré APK.

`update.json` číta aplikácia z tejto adresy:

```
https://raw.githubusercontent.com/tigermlachi/mojebyty-app-releases/main/update.json
```

## Vydanie novej verzie

Nespravuje sa ručne — v projekte aplikácie stačí spustiť:

```powershell
.\tool\publish_release.ps1 -Notes "Čo je nové v tejto verzii"
```

Skript sám zvýši číslo zostavenia, zostaví APK, aktualizuje `update.json`,
odošle zmeny sem. Telefóny novú verziu ponúknu pri najbližšom spustení
aplikácie.

## Pozor

Repozitár je verejný, aby si APK vedeli stiahnuť telefóny bez prihlásenia.
Preto sem **nikdy nedávajte** prístupové údaje, kľúče k API ani nič,
čo nemá byť verejné.
