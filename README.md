# Folyamatábra-készítő

Böngészőben futó folyamatábra-szerkesztő. Az ábra egy egyszerű, saját leírónyelvből (**ábrakód**) készül, amit egy AI is könnyen megír, te pedig kattintgatva módosíthatod. A kettő mindig együtt mozog: ha átírod a kódot, változik az ábra, ha az ábrán húzol vagy átszínezel valamit, változik a kód.

Nem kell hozzá szerver, telepítés vagy regisztráció. Az ábráid a saját böngésződben maradnak.

## Használat AI-val

1. Kattints a **Készítés AI-val** gombra, és írd le, mit szeretnél.
2. A **Kérés másolása** gomb a vágólapra teszi a kérésedet a nyelv leírásával együtt. Illeszd be bármelyik AI-nak.
3. A válaszát másold vissza az ablakba, és nyomd meg a **Kirajzolom** gombot.

A **Leírás az AI-nak** gomb (itt és a súgóban) a nyelv teljes leírását mutatja, feladat nélkül. Ezt egyszer kimásolva és átadva az AI megtanulja a nyelvet, utána elég beszélgetni vele.

Ugyanitt a meglévő ábrádat is módosíttathatod („A mostani módosítását”).

## Az ábrakód

```
cím: Csomag feladása
irány: le

start = kezdet "Megrendelés érkezik"
keszlet = döntés "Van készleten?"
rendel = lépés "Beszerzés"

csoport raktar "Raktár" szín:zöld {
  csomagol = lépés "Csomagolás"
}

kesz = vég "Feladva"

start -> keszlet
keszlet -> csomagol "igen"
keszlet -> rendel "nem" szín:piros
rendel -> keszlet vonal:szaggatott
csomagol -> kesz
```

| Mi | Hogyan |
|---|---|
| Elem | `azonosító = típus "Szöveg"` |
| Típusok | `kezdet` `vég` `lépés` `döntés` `adat` `dokumentum` `adatbázis` `alfolyamat` `kézi` `kör` `megjegyzés` |
| Nyíl | `a -> b "felirat"`, láncolva `a -> b -> c`, oda-vissza `<->`, nyílhegy nélkül `--` |
| Elem tulajdonságai | `szín:` `keret:` `betűszín:` `méret:kicsi\|normál\|nagy` `hely:x,y` `mellett:elem,x,y` |
| Nyíl tulajdonságai | `szín:` `vonal:sima\|szaggatott\|vastag` |
| Színek | fehér, szürke, kék, türkiz, zöld, sárga, narancs, piros, rózsaszín, lila, barna, fekete, vagy `#ffcc00` |
| Csoport | `csoport azonosító "Név" {` … `}` |
| Irány | `irány: le` vagy `irány: jobbra` |
| Megjegyzés | `# ...` |
| Sortörés szövegben | `\n` |

Az elrendezést a program végzi. A `hely:` akkor kerül a kódba, amikor kézzel elhúzol egy elemet, a `mellett:` pedig akkor, amikor egy + gombbal egy másik elem oldalára teszel újat (ilyenkor együtt mozognak).

## Közzététel GitHub Pagesen

A repó **Settings → Pages** oldalán: *Source: Deploy from a branch*, *Branch: main*, mappa: */ (root)*, majd *Save*. Egy-két perc múlva él az oldal. (Ingyenes GitHub-csomagban ehhez a repónak nyilvánosnak kell lennie.)

Kipróbálni enélkül is lehet: töltsd le a repót, és nyisd meg az `index.html` fájlt.

## Felépítés

| Fájl | Feladata |
|---|---|
| `js/nyelv.js` | a fordító: ábrakódból adatszerkezet, érthető hibaüzenetekkel |
| `js/szerkeszt.js` | az ábrán végzett módosítások visszaírása a kódba |
| `js/elrendezes.js` | az elemek helye és a nyilak útvonala |
| `js/rajz.js` | rajzolás (SVG) |
| `js/ai.js` | az AI-nak szóló nyelvleírás és a példák |
| `js/app.js` | a felület |
| `vendor/` | [dagre](https://github.com/dagrejs/dagre) és az IBM Plex betűtípus (licencek: `vendor/LICENCEK.txt`) |

Tesztek: `npm test` (Node 22, telepíteni nem kell semmit). Ha új elemtípus vagy tulajdonság kerül a nyelvbe, a `js/ai.js` leírását is frissíteni kell, ezt teszt ellenőrzi.
