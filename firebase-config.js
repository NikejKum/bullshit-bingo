// Hier kommt der Konfigurations-Block aus der Firebase-Konsole hinein
// (Projekteinstellungen → Allgemein → Meine Apps → Web-App → "Konfiguration").
// Diese Werte sind nicht geheim; geschützt wird über die Datenbank-Regeln (database.rules.json).
//
// Solange hier null steht, läuft die Seite im Demo-Modus: Daten bleiben nur in diesem Browser,
// mehrere Tabs spielen als verschiedene Spieler.
export const firebaseConfig = null;

/* Beispiel:
export const firebaseConfig = {
  apiKey: "AIza...",
  authDomain: "bullshit-bingo-xxxx.firebaseapp.com",
  databaseURL: "https://bullshit-bingo-xxxx-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "bullshit-bingo-xxxx",
  storageBucket: "bullshit-bingo-xxxx.appspot.com",
  messagingSenderId: "1234567890",
  appId: "1:1234567890:web:abc123"
};
*/
