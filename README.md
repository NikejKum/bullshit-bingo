# Bullshit-Bingo

Bingo für Meetings, für bis zu 10+ Personen gleichzeitig. Jeder Spieler meldet sich mit Namen an, mischt sein 4×4-Board bis zum Start beliebig oft neu und hakt dann ab. Alle sehen live als Mini-Boards, wie viele Felder die anderen schon haben (nur die Positionen, nicht die Begriffe). Wer zuerst „Bingo!“ drückt, gewinnt, und alle sehen das Board des Siegers.

Technik: statische Seite (GitHub Pages) + Firebase Realtime Database mit anonymer Anmeldung. Ohne Firebase-Konfiguration läuft die Seite im **Demo-Modus** (nur ein Browser, mehrere Tabs = mehrere Spieler).

## Dateien

| Datei | Inhalt |
|---|---|
| `index.html`, `styles.css`, `app.js` | Seite, Design, Spiellogik |
| `backend.js` | Anbindung an Firebase bzw. Demo-Modus |
| `words.js` | Standard-Wortliste beim Anlegen eines Spiels |
| `firebase-config.js` | **hier die Firebase-Konfiguration eintragen** |
| `database.rules.json` | Sicherheitsregeln für die Datenbank (in der Firebase-Konsole einfügen) |

## Einrichtung (einmalig, ca. 10 Minuten)

### 1. Firebase-Projekt
1. <https://console.firebase.google.com> öffnen, mit Google-Konto anmelden, **Projekt erstellen**, Name z. B. `bullshit-bingo`. Google Analytics kann aus bleiben.
2. **Authentication** → Jetzt starten → Anmeldemethode **Anonym** aktivieren.
3. **Authentication → Einstellungen → Autorisierte Domains** → `nikejkum.github.io` hinzufügen.
4. **Realtime Database** → Datenbank erstellen → Standort **Belgien (europe-west1)** → im **gesperrten Modus** starten.
5. Reiter **Regeln** → alles ersetzen durch den Inhalt von `database.rules.json` → **Veröffentlichen**.
6. **Projektübersicht → App hinzufügen → Web (`</>`)**, Name egal, kein Firebase Hosting. Den angezeigten `firebaseConfig`-Block kopieren und in `firebase-config.js` eintragen. Er muss eine Zeile `databaseURL` enthalten; fehlt sie, die Adresse oben in der Realtime Database kopieren und ergänzen.

Die Werte in `firebase-config.js` sind nicht geheim (sie stehen bei jeder Firebase-Webseite im Code). Geschützt wird über die Regeln aus Schritt 5.

### 2. GitHub Pages
1. Repo `bullshit-bingo` (öffentlich) mit diesen Dateien.
2. **Settings → Pages → Source: Deploy from a branch → Branch `main`, Ordner `/ (root)`** → Save.
3. Nach 1–2 Minuten ist die Seite unter `https://nikejkum.github.io/bullshit-bingo/` erreichbar.

## Spielablauf

1. **Spielleitung:** `https://nikejkum.github.io/bullshit-bingo/?host` öffnen, Spielcode (z. B. `HOLZ26`) und ein Passwort wählen. Der Link, der sich dann öffnet (`?g=HOLZ26&host=…`), ist dein Spielleiter-Zugang – als Lesezeichen speichern, nicht weitergeben.
2. Im Spielleiter-Bereich: Wortliste anpassen (ein Begriff pro Zeile, mind. 16, besser 40+), Regel wählen (Reihe/Spalte/Diagonale oder ganzes Board), Startzeit setzen oder später „Jetzt starten“.
3. **Mitspieler** bekommen den Link `https://nikejkum.github.io/bullshit-bingo/?g=HOLZ26`, geben ihren Namen ein und können bis zum Start neu mischen und Wörter vorschlagen. Vorschläge erscheinen bei der Spielleitung zum Übernehmen oder Ablehnen.
4. Zur Startzeit werden die Boards eingefroren (auch serverseitig durch die Regeln). Wer eine Linie voll hat, sieht den Knopf „Bingo!“. Der erste Druck gewinnt.
5. „Neue Runde“ setzt Sieger, Boards und Startzeit zurück, die Spieler bleiben angemeldet. „Spiel endgültig löschen“ entfernt nach dem Meeting alle Namen und Daten.

Die Spielleitung kann auch selbst mitspielen („Selbst mitspielen“ öffnet einen neuen Tab). Im Spielleiter-Bereich werden keine fremden Begriffe angezeigt, nur der Fortschritt wie bei allen anderen.

## Datenschutz

Gespeichert werden nur: der eingegebene Name, das Board, die abgehakten Felder und Wortvorschläge. Die Begriffe eines Boards kann nur der Spieler selbst lesen (bis jemand gewinnt); die abgehakten Positionen sehen alle. Keine E-Mail, kein Konto. Die Seite ist für Suchmaschinen gesperrt (`noindex`), aber für jeden mit Link erreichbar; mitspielen kann nur, wer den Spielcode kennt. Nach dem Meeting das Spiel löschen.
