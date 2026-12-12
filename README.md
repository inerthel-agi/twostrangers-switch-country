# TwoStrangers Country Skipper

Extension navigateur (Manifest V3) pour [TwoStrangers](https://twostrangers.pages.dev/chat) qui passe automatiquement les inconnus jusqu'à tomber sur une personne du pays choisi.

**Guide d'installation web** : https://inerthel-agi.github.io/twostrangers-switch-country/

> [!WARNING]
> **Navigateurs Chromium uniquement** : cette extension fonctionne exclusivement sur les navigateurs basés sur **Chromium** (**Google Chrome**, **Brave**, **Microsoft Edge**, **Opera**, **Vivaldi**, **Arc**, etc.). Elle n'est **pas compatible** avec Firefox ni Safari.

> [!NOTE]
> **Important** : tomber sur une personne du pays sélectionné ne garantit pas qu'elle restera discuter — l'autre personne peut **skip à tout moment**, y compris immédiatement après la connexion. Si elle quitte avant qu'un message soit envoyé, l'extension comptabilise le match dans **Match · no chat** et relance automatiquement la recherche.

## Fonctionnalités

- **Filtre par pays** : sélection parmi tous les pays ISO avec code + drapeau dans le popup (détection par drapeau et par nom).
- **Auto-skip configurable** : interrupteur ON/OFF et délai moyen entre chaque skip (`0.0 s` à `3.0 s`, randomisé ±50 % contre le rate-limit).
- **Alertes sur match** : signal sonore + notification système cliquable pour revenir directement sur l'onglet.
- **Statistiques en temps réel** :
  - **Strangers skipped** : nombre d'inconnus passés (mauvais pays).
  - **Match · no chat** : personnes du bon pays qui ont quitté avant tout échange.
  - **Chats started** : personnes du bon pays avec au moins un message envoyé.
- **Reprise automatique** : clique sur *Next* quand un chat se termine et sur *Try again* (avec backoff) en cas d'erreur serveur.

## Installation (mode développeur)

1. **Télécharger le projet** :
   - Téléchargez [l'archive ZIP](https://github.com/inerthel-agi/twostrangers-switch-country/archive/refs/heads/main.zip) puis décompressez-la (ou `git clone https://github.com/inerthel-agi/twostrangers-switch-country.git`).
2. **Ouvrir la page des extensions** dans votre navigateur Chromium :
   - Chrome : `chrome://extensions`
   - Brave : `brave://extensions`
   - Edge : `edge://extensions`
3. Activer le **Mode développeur** (*Developer mode*) en haut à droite.
4. Cliquer sur **Charger l'extension non empaquetée** (*Load unpacked*) et sélectionner le dossier racine du projet (celui qui contient `manifest.json`).
5. Épingler **Country Skipper** dans la barre d'outils, choisir la **Destination**, activer **Auto-skip**, puis ouvrir [twostrangers.pages.dev/chat](https://twostrangers.pages.dev/chat).

## Publier la page d'installation (GitHub Pages)

Une page web dédiée à l'installation est prête dans [`docs/index.html`](docs/index.html). Pour l'activer sur GitHub :

1. Pousser le dépôt sur GitHub.
2. Aller dans **Settings → Pages**.
3. Sous **Build and deployment**, choisir **Deploy from a branch**, branche `main` et dossier `/docs`, puis enregistrer.

## Structure du projet

```text
├── manifest.json
├── README.md
├── docs/
│   └── index.html          # Page GitHub Pages (guide d'installation)
├── icons/
│   └── icon{16,32,48,128}.png
├── src/
│   ├── background.js       # Service worker (notifications & réinjection)
│   ├── content.js          # Détection DOM, auto-skip & watchdog
│   └── popup/
│       ├── popup.html
│       ├── popup.css
│       ├── popup.js
│       └── countries.js
└── test/
    ├── harness.html
    ├── popup-preview.html
    └── run.js
```

## Tests

```bash
node test/run.js
```
