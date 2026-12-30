/* Az AI-nak szóló nyelvleírás és a beépített példák. */
(function () {
  'use strict';
  const FA = (globalThis.FA = globalThis.FA || {});

  // Ha a nyelv változik, ezt is frissíteni kell (a teszt ellenőrzi, hogy a példa lefordul-e).
  const SPEC = `Folyamatábrát kérek egy saját leírónyelven, az „ábrakódon”. A kódot egy program rajzolja ki, ezért pontosan tartsd be a szabályokat.

SZABÁLYOK
- Egy sor = egy utasítás.
- Az első sorok: "cím: Az ábra címe" és "irány: le" (fentről lefelé) vagy "irány: jobbra" (balról jobbra).
- Elem:  azonosító = típus "Szöveg"
  Az azonosító rövid, egyedi, ékezet és szóköz nélküli szó (pl. fizetes_ok).
- Típusok:
  kezdet = a folyamat eleje
  vég = a folyamat vége
  lépés = teendő, művelet
  döntés = eldöntendő kérdés, ebből több feliratozott nyíl indul
  adat = bemenő vagy kijövő adat
  dokumentum = irat, fájl, nyomtatvány
  adatbázis = nyilvántartás, tárolt adat
  alfolyamat = máshol részletezett folyamat
  kézi = kézzel végzett művelet
  kör = kapcsolódási pont (pl. "A")
  megjegyzés = magyarázat, nem lépés
- Nyíl:  egyik -> másik "felirat"      (a felirat elhagyható)
  Láncolva is lehet:  a -> b -> c
  Oda-vissza nyíl: <->     Nyílhegy nélküli vonal: --
- Tulajdonságok a sor végén, kulcs:érték alakban, szóköz nélkül:
  elemnél:  szín:kék  keret:piros  betűszín:fekete  méret:kicsi|normál|nagy
  nyílnál:  szín:piros  vonal:szaggatott|vastag
  Színek: fehér, szürke, kék, türkiz, zöld, sárga, narancs, piros, rózsaszín, lila, barna, fekete, vagy kód: #ffcc00
  Színt csak akkor adj meg, ha jelentése van: minden típusnak van saját alapszíne.
- Csoport (keret összetartozó elemek köré, pl. szervezeti egység):
  csoport raktar "Raktár" szín:zöld {
    csomagol = lépés "Csomagolás"
  }
  Csoporthoz nem köthető nyíl, csak a benne lévő elemekhez.
- Sortörés a szövegben: \\n     Megjegyzés a kódban: # jellel kezdve
- Az elrendezést a program végzi. "hely:" és "mellett:" tulajdonságot ne írj, de ha egy kapott kódban van, hagyd meg.

JÓ TANÁCS
- Az elemek szövege legyen rövid (2–6 szó).
- Minden döntésből legalább két nyíl induljon, felirattal (pl. "igen", "nem").
- Előbb az elemeket sorold fel a folyamat sorrendjében, utána a nyilakat.

PÉLDA
cím: Csomag feladása
irány: le

start = kezdet "Megrendelés érkezik"
keszlet = döntés "Van készleten?"
rendel = lépés "Beszerzés a szállítótól"

csoport raktar "Raktár" {
  csomagol = lépés "Csomagolás"
  cimke = dokumentum "Címke nyomtatása"
}

futar = lépés "Átadás a futárnak"
kesz = vég "Feladva"

start -> keszlet
keszlet -> csomagol "igen"
keszlet -> rendel "nem"
rendel -> keszlet vonal:szaggatott
csomagol -> cimke -> futar -> kesz`;

  // Önmagában is átadható, teljes leírás: feladat nélkül tanítja meg az AI-nak a nyelvet.
  const GUIDE = `Megtanítok neked egy egyszerű leírónyelvet, az „ábrakódot”. Folyamatábrákat írunk le vele, a kódot pedig a Folyamatábra-készítő nevű webes program rajzolja ki.

HOGYAN DOLGOZUNK
- Én szövegesen elmondom, milyen folyamatábrát szeretnék. Te megírod hozzá a kódot.
- A kódot bemásolom a programba, az elrendezi és kirajzolja. Te csak azt írod le, mi van az ábrán és mi mivel van összekötve.
- Az ábrát kattintgatva is módosíthatom, ilyenkor a program átírja a kódot. Ha visszaadom neked a módosított kódot, abból dolgozz tovább: csak azt változtasd meg, amit kérek, az azonosítókat és a többi sort hagyd úgy.
- Mindig a teljes kódot add vissza, egyetlen kódblokkban, ne csak a megváltozott sorokat.
- Ha a folyamatból hiányzik valami fontos (például mi történik „nem” esetén), előbb kérdezz rá röviden.

${SPEC.slice(SPEC.indexOf('SZABÁLYOK'))}

A PÉLDA MAGYARÁZATA
- A „start”, „keszlet” stb. azonosítók, az ábrán nem látszanak. Az ábrán az idézőjelek közti szöveg jelenik meg.
- A „keszlet” döntésből két feliratozott nyíl indul: „igen” és „nem”.
- A „rendel -> keszlet” nyíl visszamutat egy korábbi elemre, így készül az ismétlődés.
- A „raktar” csoport keretet rajzol a két benne lévő elem köré.

GYAKORI HIBÁK, EZEKET KERÜLD
- Két elemnek ugyanaz az azonosítója.
- A nyíl olyan azonosítóra mutat, ami nincs megadva vagy el van írva.
- A nyíl csoportra mutat a benne lévő elem helyett.
- A csoport { jele nem a sor végén van, vagy a } nem külön sorban.
- Hiányzik a szöveget lezáró idézőjel. Ha a szövegben is kell idézőjel, így írd: \\"
- Kitalált típus, szín vagy tulajdonság, ami nincs a fenti listában.
- Más nyelv (például Mermaid vagy PlantUML) jelölései.

Ha megértetted, ne írj még kódot, csak kérdezd meg, miről szóljon az ábra.
`;

  const ANSWER = 'A válaszod egyetlen kódblokk legyen a teljes ábrakóddal, magyarázat nélkül.';

  function aiPrompt(task, code, problems) {
    let out = SPEC + '\n\nFELADAT\n';
    if (code) {
      out += `Módosítsd az alábbi, meglévő ábrát. Amit a kérés nem érint, azt hagyd változatlanul (az azonosítókat is).\n\nA kérés: ${task || '(ide írd, min változtasson)'}\n\nA jelenlegi kód:\n\`\`\`\n${code.trim()}\n\`\`\`\n`;
      const errs = (problems || []).filter((p) => p.level === 'hiba');
      if (errs.length) out += `\nA program ezeket a hibákat jelezte, ezeket is javítsd:\n${errs.map((p) => `- ${p.line + 1}. sor: ${p.msg}`).join('\n')}\n`;
      out += '\n';
    } else {
      out += `Készíts új folyamatábrát erről: ${task || '(ide írd, miről szóljon az ábra)'}\n\n`;
    }
    return out + ANSWER + '\n';
  }

  const EXAMPLES = {
    'Webáruházi rendelés': `cím: Webáruházi rendelés
irány: le

start = kezdet "Vevő leadja a rendelést"
fizetes = döntés "Sikeres a fizetés?"
ertesit = lépés "Értesítés a vevőnek"

csoport raktar "Raktár" {
  keszlet = adatbázis "Készlet ellenőrzése"
  van = döntés "Van raktáron?"
  csomagol = lépés "Csomagolás"
}

beszerez = alfolyamat "Beszerzés"
szamla = dokumentum "Számla kiállítása"
futar = lépés "Átadás a futárnak"
kesz = vég "Kiszállítva"

# Nyilak
start -> fizetes
fizetes -> keszlet "igen"
fizetes -> ertesit "nem" szín:piros
ertesit -> start "újra" vonal:szaggatott
keszlet -> van
van -> csomagol "igen"
van -> beszerez "nincs"
beszerez -> keszlet
csomagol -> szamla -> futar -> kesz
`,
    'Hibabejelentés': `cím: Hibabejelentés kezelése
irány: jobbra

bejelent = kezdet "Bejelentés érkezik"
rogzit = adatbázis "Rögzítés a rendszerben"
surgos = döntés "Sürgős?"

csoport ugyfel "Ügyfélszolgálat" szín:kék {
  valasz = lépés "Válasz 2 napon belül"
}
csoport technika "Technikai csapat" szín:narancs {
  ugyelet = lépés "Ügyelet riasztása"
  javit = kézi "Hiba javítása"
}

teszt = döntés "Megjavult?"
lezar = vég "Bejelentés lezárva"

bejelent -> rogzit -> surgos
surgos -> ugyelet "igen" szín:piros vonal:vastag
surgos -> valasz "nem"
ugyelet -> javit
valasz -> javit
javit -> teszt
teszt -> lezar "igen"
teszt -> javit "nem" vonal:szaggatott
`,
    'Reggeli kávé': `cím: Reggeli kávé

ebred = kezdet "Ébresztő"
van = döntés "Van itthon kávé?"
foz = lépés "Kávéfőzés"
bolt = lépés "Irány a bolt"
tej = döntés "Tejjel?"
tejes = lépés "Tej hozzáadása"
iszik = vég "Kávézás"
tipp = megjegyzés "Este készítsd elő a kávéfőzőt!"

ebred -> van
van -> foz "igen"
van -> bolt "nem"
bolt -> foz
foz -- tipp vonal:szaggatott
foz -> tej
tej -> tejes "igen"
tej -> iszik "nem"
tejes -> iszik
`,
  };

  const BLANK = `cím: Új folyamatábra
irány: le

start = kezdet "Kezdés"
lepes1 = lépés "Első lépés"
veg = vég "Vége"

start -> lepes1 -> veg
`;

  Object.assign(FA, { SPEC, GUIDE, aiPrompt, EXAMPLES, BLANK });
})();
