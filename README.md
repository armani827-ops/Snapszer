# Snapszer (66) — webes kártyajáték

Klasszikus snapszer magyar kártyával, böngészőben. **A játékosoknak semmit nem
kell telepíteniük és regisztrálniuk sem kell:** a linket megnyitják a telefon
vagy a számítógép böngészőjében, és azonnal játszhatnak — online, szobakóddal
a partner ellen, vagy egyedül a gép ellen. A főképernyőre kitűzés (PWA) csak
opcionális extra, a játék puszta böngészőfülben is teljes értékű Androidon és
iOS-en egyaránt.

## Játékszabály (a megvalósított változat)

- 20 lapos magyar pakli (Ász, Tízes, Király, Felső, Alsó; piros, tök, makk,
  zöld), fejenként 6 lap, a talon alján lévő lap színe az adu.
- Pontok: Ász 11, Tízes 10, Király 4, Felső 3, Alsó 2; az utolsó ütés +10 pont.
- Házasság (Király + Felső azonos színből, kezdéskor, a pár egyik lapjával
  bemondva): 20 pont, aduból 40. A bemondással is ki lehet menni 66-ra.
- Amíg a talon tart, szabad a dobás. Ha a talon elfogy vagy lezárják:
  színre színt kötelező, felülütési kényszerrel; szín hiányában adut kell tenni.
- Adu-alsó: kezdéskor kicserélhető a talon alján lévő adu-lapra.
- Talon lezárása: kezdéskor kérhető; innentől nincs húzás. Ha a lezáró nem
  éri el a 66-ot, az ellenfél legalább 2 győzelmi pontot kap.
- Snapszer-bemondás (a parti elején, az első kezdő): vállalás, hogy az
  ellenfél ütése nélkül éred el a 66-ot. Siker: 3 pont; bukás: az ellenfélé a 3 pont.
- A partit az nyeri, aki eléri a 66 pontot (a program az ütés végén ezt
  automatikusan ellenőrzi). Ha senki nem éri el, az utolsó ütés nyertese nyer.
- Győzelmi pontok: az ellenfél 33+ pontot szerzett → 1; 33 alatt → 2;
  ütés nélkül maradt → 3. **A meccs 7 pontig megy.**
- Több parti egy meccsben, folyamatos álláskijelzéssel; az osztó partinként vált.

A szabály minden lépését a szerver ellenőrzi (ugyanaz a játékmotor fut a
szerveren és a gép elleni módban), így a kliens felől nem lehet csalni:
szabálytalan lapot a szerver visszautasít.

## Helyi indítás

```bash
npm install
npm start          # http://localhost:8080
```

A `PORT` környezeti változóval másik port adható meg. A játék egy böngészőben
a „Játék gép ellen" gombbal azonnal kipróbálható; online módhoz két böngészőfül
vagy két eszköz kell (az egyik szobát hoz létre, a másik a kóddal csatlakozik).

## Telepítés ingyenes tárhelyre (a játékosoknak ezután csak a link kell)

A csomag egyetlen Node-folyamat: a szerver a játékot és a weboldalt is
kiszolgálja. Bármelyik Node-ot futtató ingyenes szint megfelel.

### Render (free) — javasolt, kártyaadat nélkül

1. Tedd fel a projektet egy GitHub-repóba.
2. render.com → **New → Web Service** → válaszd a repót.
3. Beállítások: Runtime: **Node**; Build Command: `npm install`;
   Start Command: `npm start`. A Render a `PORT` változót automatikusan adja.
4. **Create Web Service** — pár perc múlva él a `https://<neved>.onrender.com`
   cím. Ezt a linket küldd el, akivel játszani akarsz.

### Railway / Fly.io

- Railway: új projekt GitHub-repóból, a start parancs `npm start` — a felület
  a többi beállítást felismeri.
- Fly.io: `fly launch` a projekt mappájában (Dockerfile-t generál), majd
  `fly deploy`. A `PORT`-ot a Fly adja.

### Őszinte korlátok az ingyenes szintekről

- **Alvó szerver:** a Render ingyenes szintje kb. 15 perc tétlenség után
  elaltatja a szervert; az első kattintásra **kb. 30–60 másodperc** alatt
  ébred fel. Aki először nyitja meg a linket, ennyit vár — utána a játék
  folyamatos. (Fizetős szinten ez nincs, de a játékhoz nem szükséges.)
- **A szobák a szerver memóriájában élnek:** szerver-újraindításkor
  (pl. új telepítéskor vagy alvásból ébredés utáni újraindulásnál ritkán)
  a futó meccs elvész, újat kell indítani. Egy szoba 15 perc teljes
  tétlenség után szűnik meg; bontott kapcsolat esetén a játékos a szobakóddal
  és ugyanazzal a böngészővel vissza tud csatlakozni a helyére.
- Az ingyenes szintek forgalmi/erőforrás-korlátai két játékosra bőven elegendők.
- HTTPS: az ingyenes szolgáltatók saját címe (pl. `*.onrender.com`) eleve
  HTTPS, így a biztonságos WebSocket (wss) és a PWA is működik rajta.

## Felépítés

```
server.js          HTTP + WebSocket szerver, szobakezelés, újracsatlakozás
game/engine.js     a teljes játékszabály (szerver és böngésző is ezt használja)
public/            a webes felület (HTML/CSS/JS), PWA-manifest, service worker
test/simulate.js   automatizált próba: npm test
```

## Teszt

`npm test` — szabály-ellenőrzések, bot–bot teljes meccs, 30 véletlen
szabályos meccs stresszpróbája, valamint egy valós online próba: a szerver
külön folyamatban indul, két WebSocket-kliens játszik le teljes partikat,
újracsatlakozással együtt. Utolsó futás: **13/13 ellenőrzés PASS**.

## Megjegyzések

- A kártyalapok rajzolt (SVG) megjelenítésűek, a magyar színek (piros, tök,
  makk, zöld) stilizált jeleivel — nem szkennelt kártyaképek.
- A bot egyszerű, szabályosan játszó ellenfél gyakorláshoz: házasságot mond,
  adu-alsót cserél, értékes ütéseket visz el, zárt fázisban a legolcsóbb
  nyerővel vagy dobással válaszol. Nem „profi" játékos, kezdésnek jó.
- Hangok és többjátékos (3–4 fős) mód nincs benne; a klasszikus snapszer
  kétszemélyes játék.
