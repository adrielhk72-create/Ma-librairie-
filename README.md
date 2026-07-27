# Gestion de librairie — Stock, Ventes & Facturation

Application complète : stock en temps réel, facturation, achats, clients/fournisseurs, paiements partiels, retours et rapports (recettes, bénéfices, produits les plus vendus, stock faible).

## Stack

- Node.js + Express (API)
- SQLite via `better-sqlite3` (base de données locale, un seul fichier `librairie.db`)
- Frontend en HTML/CSS/JS vanilla, servi directement par Express (aucun build à faire)

## Structure

```
server.js        → API (produits, achats, ventes, factures, paiements, retours, rapports)
db.js             → schéma de la base de données + connexion
public/index.html → interface (onglets Vente / Stock / Achats / Factures / Rapports)
public/style.css
public/app.js
```

## Déploiement sur Railway (depuis GitHub, sans terminal)

1. Crée un nouveau dépôt GitHub et mets-y tout le contenu de ce dossier (via l'interface web GitHub : "Add file" → "Upload files").
2. Sur Railway : **New Project → Deploy from GitHub repo**, choisis ce dépôt.
3. Railway détecte `package.json` et lance automatiquement `npm install` puis `npm start`.
4. Dans l'onglet **Variables**, rien n'est requis pour démarrer (le port est fourni automatiquement par Railway).
5. **Important — persistance des données** : par défaut, le système de fichiers de Railway est éphémère (le fichier `librairie.db` peut être effacé à chaque redéploiement). Pour éviter de perdre le stock et les factures :
   - Va dans l'onglet **Volumes** du service Railway.
   - Crée un volume et monte-le sur `/app` (ou le dossier où vit `librairie.db`).
   - Cela garantit que la base de données survit aux redéploiements.
6. Une fois déployé, Railway te donne une URL publique (`xxx.up.railway.app`) — c'est ton logiciel de caisse accessible depuis ton téléphone.

## Utilisation

- **Vente** : touche un produit pour l'ajouter au panier, ajuste les quantités, choisis le mode de paiement, encaisse → un reçu stylisé s'affiche avec le numéro de facture.
- **Stock** : liste des produits avec prix d'achat/vente, marge et stock ; ajoute un nouveau produit via "+ Nouveau produit". Une alerte s'affiche si le stock passe sous le seuil défini.
- **Achats** : enregistre une entrée de marchandise (fournisseur, quantité, prix d'achat) → le stock du produit est incrémenté automatiquement et son prix d'achat est mis à jour.
- **Factures** : historique de toutes les factures, avec possibilité de revoir le reçu.
- **Rapports** : recette et bénéfice du jour, produits les plus vendus, produits en stock faible.

## Connexion & rôles (nouveau)

Au premier démarrage, un compte administrateur est créé automatiquement :

- **Identifiant** : `admin`
- **Mot de passe** : `admin123`

⚠️ **Change ce mot de passe immédiatement** après le premier lancement (bouton 🔑 dans la barre du haut, ou onglet Utilisateurs).

Trois rôles existent, avec des accès différents :

| Rôle | Accès |
|---|---|
| **Administrateur** | Tout, y compris la gestion des utilisateurs et l'historique des actions |
| **Gestionnaire de stock** | Stock, achats, rapports, tableau de bord |
| **Caissier** | Vente, factures, rapports, tableau de bord |

Chaque utilisateur peut avoir une question secrète pour réinitialiser son mot de passe sans email/SMS (lien "Mot de passe oublié ?" sur l'écran de connexion). L'administrateur peut aussi réinitialiser le mot de passe de n'importe quel utilisateur depuis l'onglet Utilisateurs.

Toutes les actions importantes (ventes, achats, retours, création/modification de produits ou d'utilisateurs) sont enregistrées dans un historique consultable via `GET /api/historique` (admin uniquement).

## Phase 4 (nouveau)

- **Comptabilité** : nouvel onglet (admin) avec résultat par période (recettes − achats payés − dépenses), balance générale depuis le début (solde de caisse, dette clients, dette fournisseurs), et un journal de caisse chronologique.
- **Sauvegarde automatique** : une sauvegarde de la base est créée chaque jour (les 14 dernières sont gardées), + un bouton pour en créer une immédiatement. Téléchargement possible depuis l'onglet Paramètres.
- **Restauration** : possible depuis une sauvegarde, mais ⚠️ **cela redémarre le processus** (Railway le relance automatiquement ; en local il faut relancer `npm start` toi-même). Je n'ai pas pu tester ce mécanisme en conditions réelles ici (pas de réseau dans ce sandbox) — teste-le d'abord sur une sauvegarde sans importance avant de t'y fier en production.
- **Paiement mixte** : possibilité de répartir un paiement entre espèces et mobile money sur une même vente, en plus d'espèces/Orange Money/MTN MoMo/carte/virement.
- **Deux emplacements de stock** (Magasin principal + Dépôt) avec transfert dans les deux sens et historique des transferts. *(J'ai simplifié "multi-magasins" à ces deux emplacements plutôt qu'un système à N magasins illimités, pour rester sur quelque chose de solide — dis-moi si tu as vraiment besoin de plus de deux emplacements.)*
- **Mode sombre** : bouton 🌙 dans la barre du haut, préférence mémorisée sur l'appareil.
- **Notifications sonores** : un bip différent pour vente réussie / erreur.
- **Sécurité** : déconnexion automatique après 15 minutes d'inactivité, confirmation avant restauration de sauvegarde.
- **Mode hors-ligne (partiel)** : l'interface se charge même sans connexion (déjà en cache via le PWA), et une vente faite hors-ligne est gardée en mémoire sur l'appareil puis synchronisée automatiquement au retour du réseau (indicateur 🟢🟡🔴 dans la barre du haut). Les autres opérations (achats, dépenses, gestion des utilisateurs…) nécessitent toujours une connexion.

**Sur "synchronisation cloud"** : l'app tourne déjà comme un site web centralisé sur Railway — téléphone, PC et tablette qui s'y connectent voient tous la même base de données en temps réel. C'est déjà la synchronisation cloud demandée ; il n'y a pas de copie locale séparée à réconcilier, sauf pour les ventes hors-ligne décrites ci-dessus.

## Phase 3 (nouveau)

- **Types de produits** : chaque produit peut être un **Livre** (ISBN, auteur, éditeur, matière, classe, niveau, année scolaire), un **Cahier** (marque, pagination, format, couleur) ou une fourniture générale/accessoire — les champs pertinents apparaissent automatiquement selon le type choisi.
- **Recherche ultra rapide** dans l'onglet Stock : nom, code-barres, ISBN, auteur, catégorie ou classe, en un seul champ.
- **Export** : produits en CSV et Excel (.xlsx), clients/fournisseurs/factures en CSV — boutons "⬇️ Export" dans chaque onglet concerné.
- **Import Excel** : un bouton "⬆️ Importer Excel" dans l'onglet Stock permet d'ajouter des produits en masse depuis un fichier .xlsx (mêmes en-têtes que le fichier exporté — le plus simple est d'exporter d'abord pour avoir le bon modèle, le remplir, puis l'importer).

⚠️ Pas d'export PDF direct pour l'instant : pour un PDF, utilise l'impression navigateur (🖨️ déjà en place sur les reçus et étiquettes) — un vrai générateur PDF serveur n'a pas pu être testé dans cet environnement sans accès réseau et sera ajouté si besoin dans une prochaine phase.

## Phase 2 (nouveau)

- **Codes-barres** : générés automatiquement à la création d'un produit (ou saisis manuellement), recherche instantanée par scan (douchette USB = clavier, tape le code + Entrée dans l'onglet Vente), impression d'étiquettes (nom, prix, code-barres CODE128).
- **Reçus professionnels** : logo, nom, adresse, téléphone, WhatsApp, email, numéro fiscal, nom du caissier, QR code — tout est configurable dans l'onglet **Paramètres** (admin).
- **Clients** : adresse, cumul des achats, dette (factures impayées/partielles), fidélité automatique (badge ⭐ dès que le seuil configuré est atteint).
- **Fournisseurs** : adresse, ville, WhatsApp, historique des commandes, dette due (achats non entièrement payés).
- **Dépenses** : transport, salaire, eau, électricité, internet, loyer, autre — déduites du bénéfice pour obtenir le **bénéfice réel** affiché sur le tableau de bord.

Bibliothèques externes utilisées (via CDN, nécessitent une connexion internet) : JsBarcode (codes-barres), QRCode.js (QR code du reçu).

## Notes sur la logique métier

- Chaque vente : vérifie le stock disponible → crée la facture + ses lignes → décrémente le stock → enregistre le paiement (total ou partiel) → alimente automatiquement les rapports de recette et de bénéfice.
- Le bénéfice est calculé ligne par ligne : `(prix_vente − prix_achat_au_moment_de_la_vente) × quantité`, donc il reste exact même si le prix d'achat change plus tard.
- Un retour de produit réintègre automatiquement la quantité au stock.
- Les paiements partiels sont supportés : une facture peut être `payee`, `partielle` ou `impayee`, et on peut ajouter un paiement complémentaire plus tard via `POST /api/factures/:id/paiements`.

## Utiliser l'application comme une vraie appli (PWA)

Le site est installable — une fois déployé (ou lancé en local), ouvre-le dans Chrome/Edge et :
- **Sur téléphone Android** : menu ⋮ → "Ajouter à l'écran d'accueil" / "Installer l'application".
- **Sur ordinateur (Chrome/Edge)** : une icône d'installation apparaît dans la barre d'adresse (à droite), ou menu ⋮ → "Installer Ma Librairie...".

Ça crée une icône dédiée, dans une fenêtre sans barre d'adresse, comme une vraie application — sans passer par l'App Store ni le Play Store.

## Faire tourner l'application directement sur un ordinateur (sans Railway)

1. Installe **Node.js** (version 18 ou plus) depuis nodejs.org si ce n'est pas déjà fait.
2. Copie le dossier `librairie-app` sur l'ordinateur (ou clone le dépôt GitHub avec `git clone ...`).
3. Ouvre un terminal dans ce dossier et lance :
   ```
   npm install
   npm start
   ```
4. Ouvre `http://localhost:3000` dans le navigateur.

La base de données (`librairie.db`) sera créée directement dans le dossier du projet. C'est totalement indépendant de la version déployée sur Railway — les deux ont chacune leurs propres données.



- Authentification (login vendeur/gérant)
- Export PDF du reçu
- Gestion multi-boutique
- Intégration directe Orange Money / MTN MoMo pour l'encaissement
