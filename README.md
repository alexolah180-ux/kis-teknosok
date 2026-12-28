# Kis teknősök – online

4 fájl, külső csomag nem kell: `server.js` (szerver), `index.html` (játék), `package.json`, `README.md`.

## Közzététel az interneten (GitHub + Render)

1. **GitHub:** regisztrálj a https://github.com oldalon, majd **New repository** → név: `kis-teknosok` → **Create repository**.
2. A repó oldalán: **uploading an existing file** → tallózd be mind a 4 fájlt → **Commit changes**.
   A fájlok neve pontosan maradjon ez, és legyenek a repó gyökerében (ne mappában).
3. **Render:** lépj be a https://render.com oldalon a GitHub-fiókoddal.
4. **New → Web Service** → válaszd ki a `kis-teknosok` repót.
5. Beállítások:
   - Language: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: **Free**
6. **Deploy**. Pár perc múlva kapsz egy linket, például `https://kis-teknosok.onrender.com`. Ez a játék linkje, telefonon és gépen is.

## Játék

1. Nyisd meg a linket, írd be a neved és egy saját 5 számjegyű kódot, majd **Szoba létrehozása** (üresen hagyva kapsz egy véletlen kódot).
2. **Meghívó link** → küldd el a barátodnak (vagy mondd meg a kódot).
3. Ő beírja a nevét és ugyanazt a kódot, **Csatlakozás**.

- A ★ a házigazda: ő állítja a napszakot és az időjárást, és az ő gépe mozgatja a cápát, a testvéreket és a sellőket. Ha kilép vagy háttérbe teszi a játékot, más veszi át.
- Zöld pont: online, sárga: távol, szürke: offline.
- Szobánként legfeljebb 8 játékos. A találkozások közösek.

## Jó tudni

- Az ingyenes Render-szerver 15 perc forgalom nélküli idő után elalszik; az első megnyitás ilyenkor kb. 1 perc.
- A szobák a szerver memóriájában vannak: újraindítás vagy újabb feltöltés után új szobát kell nyitni.
- Frissítés: töltsd fel újra a módosított fájlt a GitHubra, a Render újratelepíti.
- Kipróbálás saját gépen (Node.js 18+): `node server.js`, majd http://localhost:3000
