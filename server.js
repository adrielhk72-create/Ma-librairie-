const express = require('express');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const session = require('express-session');
const XLSX = require('xlsx');
const multer = require('multer');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const db = require('./db');

const DB_DIR = process.env.DB_DIR || __dirname;
const DOSSIER_SAUVEGARDES = path.join(DB_DIR, 'sauvegardes');
if (!fs.existsSync(DOSSIER_SAUVEGARDES)) fs.mkdirSync(DOSSIER_SAUVEGARDES, { recursive: true });

function creerSauvegarde() {
  const horodatage = new Date().toISOString().replace(/[:.]/g, '-');
  const fichier = path.join(DOSSIER_SAUVEGARDES, `sauvegarde-${horodatage}.db`);
  db.backup(fichier)
    .then(() => {
      // Conserve seulement les 14 dernieres sauvegardes automatiques
      const fichiers = fs.readdirSync(DOSSIER_SAUVEGARDES).filter(f => f.endsWith('.db')).sort();
      while (fichiers.length > 14) fs.unlinkSync(path.join(DOSSIER_SAUVEGARDES, fichiers.shift()));
    })
    .catch(err => console.error('Erreur sauvegarde automatique :', err.message));
  return fichier;
}
// Sauvegarde automatique au demarrage puis toutes les 24h
creerSauvegarde();
setInterval(creerSauvegarde, 24 * 60 * 60 * 1000);

const app = express();
app.use(express.json());

app.use(session({
  secret: process.env.SESSION_SECRET || 'ma-librairie-cle-locale-a-changer',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 12 * 60 * 60 * 1000, // 12h
    sameSite: 'lax'
  }
}));

const today = () => new Date().toISOString().slice(0, 10);

/* ---------- JOURNAL D'ACTIONS ---------- */
function journaliser(req, action, details) {
  const u = req.session.utilisateur;
  db.prepare(`
    INSERT INTO historique (utilisateur_id, utilisateur_nom, action, details)
    VALUES (?,?,?,?)
  `).run(u ? u.id : null, u ? u.nom : null, action, details ? JSON.stringify(details) : null);
}

/* ---------- AUTHENTIFICATION & PERMISSIONS ---------- */
function requireAuth(req, res, next) {
  if (!req.session.utilisateur) {
    return res.status(401).json({ error: 'Connexion requise' });
  }
  next();
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.session.utilisateur) {
      return res.status(401).json({ error: 'Connexion requise' });
    }
    if (!roles.includes(req.session.utilisateur.role)) {
      return res.status(403).json({ error: "Vous n'avez pas la permission pour cette action" });
    }
    next();
  };
}

/* ---------- ROUTES PUBLIQUES : LOGIN ---------- */
app.post('/api/login', (req, res) => {
  const { identifiant, mot_de_passe } = req.body;
  if (!identifiant || !mot_de_passe) {
    return res.status(400).json({ error: 'Identifiant et mot de passe requis' });
  }
  const u = db.prepare('SELECT * FROM utilisateurs WHERE identifiant = ?').get(identifiant);
  if (!u || !u.actif || !bcrypt.compareSync(mot_de_passe, u.mot_de_passe_hash)) {
    return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect' });
  }
  req.session.utilisateur = { id: u.id, nom: u.nom, identifiant: u.identifiant, role: u.role, photo: u.photo };
  journaliser(req, 'connexion', { identifiant: u.identifiant });
  res.json({ ok: true, utilisateur: req.session.utilisateur });
});

app.post('/api/logout', (req, res) => {
  journaliser(req, 'deconnexion', {});
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  if (!req.session.utilisateur) return res.status(401).json({ error: 'Non connecte' });
  res.json(req.session.utilisateur);
});

app.post('/api/changer-mot-de-passe', requireAuth, (req, res) => {
  const { ancien_mot_de_passe, nouveau_mot_de_passe } = req.body;
  if (!nouveau_mot_de_passe || nouveau_mot_de_passe.length < 4) {
    return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 4 caracteres' });
  }
  const u = db.prepare('SELECT * FROM utilisateurs WHERE id = ?').get(req.session.utilisateur.id);
  if (!bcrypt.compareSync(ancien_mot_de_passe || '', u.mot_de_passe_hash)) {
    return res.status(401).json({ error: 'Mot de passe actuel incorrect' });
  }
  const hash = bcrypt.hashSync(nouveau_mot_de_passe, 10);
  db.prepare('UPDATE utilisateurs SET mot_de_passe_hash = ? WHERE id = ?').run(hash, u.id);
  journaliser(req, 'changement_mot_de_passe', {});
  res.json({ ok: true });
});

// Recuperation de mot de passe via question secrete (pas d'email/SMS disponible)
app.post('/api/mot-de-passe-oublie/question', (req, res) => {
  const { identifiant } = req.body;
  const u = db.prepare('SELECT question_secrete FROM utilisateurs WHERE identifiant = ?').get(identifiant);
  if (!u || !u.question_secrete) return res.status(404).json({ error: 'Aucune question secrete configuree pour ce compte' });
  res.json({ question: u.question_secrete });
});

app.post('/api/mot-de-passe-oublie/reinitialiser', (req, res) => {
  const { identifiant, reponse_secrete, nouveau_mot_de_passe } = req.body;
  const u = db.prepare('SELECT * FROM utilisateurs WHERE identifiant = ?').get(identifiant);
  if (!u || !u.reponse_secrete_hash) return res.status(404).json({ error: 'Compte introuvable ou question secrete non configuree' });
  if (!bcrypt.compareSync((reponse_secrete || '').trim().toLowerCase(), u.reponse_secrete_hash)) {
    return res.status(401).json({ error: 'Reponse incorrecte' });
  }
  if (!nouveau_mot_de_passe || nouveau_mot_de_passe.length < 4) {
    return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 4 caracteres' });
  }
  const hash = bcrypt.hashSync(nouveau_mot_de_passe, 10);
  db.prepare('UPDATE utilisateurs SET mot_de_passe_hash = ? WHERE id = ?').run(hash, u.id);
  res.json({ ok: true });
});

/* ---------- GESTION DES UTILISATEURS (admin uniquement) ---------- */
app.get('/api/utilisateurs', requireRole('admin'), (req, res) => {
  res.json(db.prepare('SELECT id, nom, identifiant, role, photo, actif, cree_le FROM utilisateurs ORDER BY nom').all());
});

app.post('/api/utilisateurs', requireRole('admin'), (req, res) => {
  const { nom, identifiant, mot_de_passe, role, photo, question_secrete, reponse_secrete } = req.body;
  if (!nom || !identifiant || !mot_de_passe || !role) {
    return res.status(400).json({ error: 'nom, identifiant, mot_de_passe et role sont requis' });
  }
  if (!['admin', 'gestionnaire_stock', 'caissier'].includes(role)) {
    return res.status(400).json({ error: 'Role invalide' });
  }
  try {
    const hash = bcrypt.hashSync(mot_de_passe, 10);
    const reponseHash = reponse_secrete ? bcrypt.hashSync(reponse_secrete.trim().toLowerCase(), 10) : null;
    const info = db.prepare(`
      INSERT INTO utilisateurs (nom, identifiant, mot_de_passe_hash, role, photo, question_secrete, reponse_secrete_hash)
      VALUES (?,?,?,?,?,?,?)
    `).run(nom, identifiant, hash, role, photo || null, question_secrete || null, reponseHash);
    journaliser(req, 'creation_utilisateur', { identifiant, role });
    res.json({ id: info.lastInsertRowid });
  } catch (e) {
    res.status(400).json({ error: e.message.includes('UNIQUE') ? 'Cet identifiant existe deja' : e.message });
  }
});

app.put('/api/utilisateurs/:id', requireRole('admin'), (req, res) => {
  const { nom, role, actif, photo } = req.body;
  if (!['admin', 'gestionnaire_stock', 'caissier'].includes(role)) {
    return res.status(400).json({ error: 'Role invalide' });
  }
  db.prepare(`
    UPDATE utilisateurs SET nom = ?, role = ?, actif = ?, photo = ? WHERE id = ?
  `).run(nom, role, actif ? 1 : 0, photo || null, req.params.id);
  journaliser(req, 'modification_utilisateur', { id: req.params.id, role, actif });
  res.json({ ok: true });
});

app.post('/api/utilisateurs/:id/reinitialiser-mot-de-passe', requireRole('admin'), (req, res) => {
  const { nouveau_mot_de_passe } = req.body;
  if (!nouveau_mot_de_passe || nouveau_mot_de_passe.length < 4) {
    return res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 4 caracteres' });
  }
  const hash = bcrypt.hashSync(nouveau_mot_de_passe, 10);
  db.prepare('UPDATE utilisateurs SET mot_de_passe_hash = ? WHERE id = ?').run(hash, req.params.id);
  journaliser(req, 'reinitialisation_mot_de_passe', { id: req.params.id });
  res.json({ ok: true });
});

app.get('/api/historique', requireRole('admin'), (req, res) => {
  res.json(db.prepare('SELECT * FROM historique ORDER BY date DESC LIMIT 200').all());
});

/* ---------- A PARTIR D'ICI : TOUTES LES ROUTES METIER REQUIERENT UNE CONNEXION ---------- */
app.use('/api', requireAuth);
app.use(express.static(path.join(__dirname, 'public')));

function genererNumeroFacture() {
  const jour = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const row = db.prepare(
    `SELECT COUNT(*) AS n FROM factures WHERE numero LIKE ?`
  ).get(`F-${jour}-%`);
  const seq = String(row.n + 1).padStart(3, '0');
  return `F-${jour}-${seq}`;
}

// Recherche ultra rapide multi-criteres (nom, code-barres, ISBN, auteur, categorie, classe)
app.get('/api/produits/recherche', (req, res) => {
  const q = `%${(req.query.q || '').toLowerCase()}%`;
  const rows = db.prepare(`
    SELECT p.*, c.nom AS categorie_nom, f.nom AS fournisseur_nom
    FROM produits p
    LEFT JOIN categories c ON c.id = p.categorie_id
    LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
    WHERE p.actif = 1 AND (
      LOWER(p.nom) LIKE ? OR LOWER(COALESCE(p.code_barre,'')) LIKE ? OR
      LOWER(COALESCE(p.isbn,'')) LIKE ? OR LOWER(COALESCE(p.auteur,'')) LIKE ? OR
      LOWER(COALESCE(c.nom,'')) LIKE ? OR LOWER(COALESCE(p.classe,'')) LIKE ?
    )
    ORDER BY p.nom
  `).all(q, q, q, q, q, q);
  res.json(rows);
});

/* ---------- EXPORT / IMPORT ---------- */
function versCsv(lignes, colonnes) {
  const echapper = (v) => {
    const s = v == null ? '' : String(v);
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const entete = colonnes.map(c => c.label).join(';');
  const corps = lignes.map(l => colonnes.map(c => echapper(l[c.champ])).join(';')).join('\n');
  return '\uFEFF' + entete + '\n' + corps; // BOM pour un affichage correct des accents dans Excel
}

const COLONNES_PRODUITS = [
  { champ: 'nom', label: 'Nom' }, { champ: 'type_produit', label: 'Type' },
  { champ: 'code_barre', label: 'Code-barres' }, { champ: 'categorie_nom', label: 'Categorie' },
  { champ: 'prix_achat', label: 'Prix achat' }, { champ: 'prix_vente', label: 'Prix vente' },
  { champ: 'stock', label: 'Stock' }, { champ: 'seuil_alerte', label: 'Seuil alerte' },
  { champ: 'isbn', label: 'ISBN' }, { champ: 'auteur', label: 'Auteur' }, { champ: 'editeur', label: 'Editeur' },
  { champ: 'classe', label: 'Classe' }, { champ: 'matiere', label: 'Matiere' },
  { champ: 'annee_scolaire', label: 'Annee scolaire' }, { champ: 'niveau', label: 'Niveau' },
  { champ: 'marque', label: 'Marque' }, { champ: 'pagination', label: 'Pagination' },
  { champ: 'format', label: 'Format' }, { champ: 'couleur', label: 'Couleur' },
];

function getProduitsAvecCategorie() {
  return db.prepare(`
    SELECT p.*, c.nom AS categorie_nom FROM produits p
    LEFT JOIN categories c ON c.id = p.categorie_id WHERE p.actif = 1 ORDER BY p.nom
  `).all();
}

app.get('/api/export/produits.csv', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const csv = versCsv(getProduitsAvecCategorie(), COLONNES_PRODUITS);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="produits.csv"');
  res.send(csv);
});

app.get('/api/export/produits.xlsx', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const lignes = getProduitsAvecCategorie().map(p => Object.fromEntries(COLONNES_PRODUITS.map(c => [c.label, p[c.champ]])));
  const feuille = XLSX.utils.json_to_sheet(lignes);
  const classeur = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(classeur, feuille, 'Produits');
  const buffer = XLSX.write(classeur, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="produits.xlsx"');
  res.send(buffer);
});

app.get('/api/export/clients.csv', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients ORDER BY nom').all();
  const csv = versCsv(clients, [
    { champ: 'nom', label: 'Nom' }, { champ: 'telephone', label: 'Telephone' },
    { champ: 'email', label: 'Email' }, { champ: 'adresse', label: 'Adresse' },
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="clients.csv"');
  res.send(csv);
});

app.get('/api/export/fournisseurs.csv', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const fournisseurs = db.prepare('SELECT * FROM fournisseurs ORDER BY nom').all();
  const csv = versCsv(fournisseurs, [
    { champ: 'nom', label: 'Nom' }, { champ: 'telephone', label: 'Telephone' }, { champ: 'whatsapp', label: 'WhatsApp' },
    { champ: 'ville', label: 'Ville' }, { champ: 'adresse', label: 'Adresse' },
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="fournisseurs.csv"');
  res.send(csv);
});

app.get('/api/export/factures.csv', requireRole('admin', 'caissier'), (req, res) => {
  const factures = db.prepare(`
    SELECT f.numero, f.date, COALESCE(c.nom,'Client de passage') AS client_nom, f.total, f.montant_paye, f.statut, f.mode_paiement, f.caissier_nom
    FROM factures f LEFT JOIN clients c ON c.id = f.client_id ORDER BY f.date DESC
  `).all();
  const csv = versCsv(factures, [
    { champ: 'numero', label: 'Numero' }, { champ: 'date', label: 'Date' }, { champ: 'client_nom', label: 'Client' },
    { champ: 'total', label: 'Total' }, { champ: 'montant_paye', label: 'Paye' }, { champ: 'statut', label: 'Statut' },
    { champ: 'mode_paiement', label: 'Mode paiement' }, { champ: 'caissier_nom', label: 'Caissier' },
  ]);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="factures.csv"');
  res.send(csv);
});

// Import de produits depuis un fichier Excel (memes en-tetes que l'export .xlsx)
app.post('/api/produits/import', requireRole('admin', 'gestionnaire_stock'), upload.single('fichier'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Aucun fichier recu' });

  // Stock de destination : "magasin" (colonne stock) ou "depot" (colonne stock_depot)
  const cible = req.body.cible === 'depot' ? 'depot' : 'magasin';
  const colonneStock = cible === 'depot' ? 'stock_depot' : 'stock';

  let lignes;
  try {
    const classeur = XLSX.read(req.file.buffer, { type: 'buffer' });
    const feuille = classeur.Sheets[classeur.SheetNames[0]];
    lignes = XLSX.utils.sheet_to_json(feuille);
  } catch (e) {
    return res.status(400).json({ error: 'Fichier Excel illisible : ' + e.message });
  }

  const labelVersChamp = Object.fromEntries(COLONNES_PRODUITS.map(c => [c.label, c.champ]));
  const insert = db.prepare(`
    INSERT INTO produits (nom, prix_achat, prix_vente, ${colonneStock}, seuil_alerte, code_barre, type_produit,
      isbn, auteur, editeur, classe, matiere, annee_scolaire, niveau, marque, pagination, format, couleur)
    VALUES (@nom, @prix_achat, @prix_vente, @stock, @seuil_alerte, @code_barre, @type_produit,
      @isbn, @auteur, @editeur, @classe, @matiere, @annee_scolaire, @niveau, @marque, @pagination, @format, @couleur)
  `);
  // Si un produit existe deja (meme nom et meme code-barres), on ajoute la quantite au stock cible
  // plutot que de creer un doublon.
  const trouverExistant = db.prepare(`
    SELECT id FROM produits WHERE actif = 1 AND nom = @nom
      AND (code_barre = @code_barre OR (code_barre IS NULL AND @code_barre IS NULL))
    LIMIT 1
  `);
  const ajouterStockExistant = db.prepare(`UPDATE produits SET ${colonneStock} = ${colonneStock} + ? WHERE id = ?`);

  let importes = 0;
  const erreurs = [];
  const tx = db.transaction(() => {
    lignes.forEach((ligne, index) => {
      const p = {};
      for (const [label, valeur] of Object.entries(ligne)) {
        const champ = labelVersChamp[label];
        if (champ) p[champ] = valeur;
      }
      if (!p.nom || p.prix_vente == null) {
        erreurs.push(`Ligne ${index + 2} ignoree (nom ou prix de vente manquant)`);
        return;
      }
      const quantite = Number(p.stock) || 0;
      const codeBarre = p.code_barre || null;
      const existant = trouverExistant.get({ nom: p.nom, code_barre: codeBarre });
      if (existant) {
        ajouterStockExistant.run(quantite, existant.id);
      } else {
        insert.run({
          nom: p.nom, prix_achat: Number(p.prix_achat) || 0, prix_vente: Number(p.prix_vente) || 0,
          stock: quantite, seuil_alerte: Number(p.seuil_alerte) || 5,
          code_barre: codeBarre, type_produit: p.type_produit || 'general',
          isbn: p.isbn || null, auteur: p.auteur || null, editeur: p.editeur || null,
          classe: p.classe || null, matiere: p.matiere || null, annee_scolaire: p.annee_scolaire || null,
          niveau: p.niveau || null, marque: p.marque || null, pagination: p.pagination || null,
          format: p.format || null, couleur: p.couleur || null,
        });
      }
      importes++;
    });
  });
  tx();
  journaliser(req, 'import_produits', { importes, erreurs: erreurs.length, cible });
  res.json({ importes, erreurs });
});

/* ---------- SAUVEGARDES ---------- */
app.get('/api/sauvegardes', requireRole('admin'), (req, res) => {
  const fichiers = fs.readdirSync(DOSSIER_SAUVEGARDES)
    .filter(f => f.endsWith('.db'))
    .map(f => {
      const stats = fs.statSync(path.join(DOSSIER_SAUVEGARDES, f));
      return { nom: f, taille: stats.size, date: stats.mtime };
    })
    .sort((a, b) => b.date - a.date);
  res.json(fichiers);
});

app.post('/api/sauvegardes/creer', requireRole('admin'), (req, res) => {
  const fichier = creerSauvegarde();
  journaliser(req, 'creation_sauvegarde', { fichier: path.basename(fichier) });
  res.json({ ok: true, fichier: path.basename(fichier) });
});

app.get('/api/sauvegardes/:fichier/telecharger', requireRole('admin'), (req, res) => {
  const cible = path.join(DOSSIER_SAUVEGARDES, path.basename(req.params.fichier));
  if (!fs.existsSync(cible)) return res.status(404).json({ error: 'Sauvegarde introuvable' });
  res.download(cible);
});

// Restaure une sauvegarde : remplace le fichier de base actif puis redemarre le processus
// (Railway et la plupart des gestionnaires de process redemarrent automatiquement l'appli).
app.post('/api/sauvegardes/:fichier/restaurer', requireRole('admin'), (req, res) => {
  const source = path.join(DOSSIER_SAUVEGARDES, path.basename(req.params.fichier));
  if (!fs.existsSync(source)) return res.status(404).json({ error: 'Sauvegarde introuvable' });
  const cheminActif = path.join(DB_DIR, 'librairie.db');
  try {
    db.pragma('wal_checkpoint(TRUNCATE)');
    fs.copyFileSync(source, cheminActif);
    // Supprime les fichiers WAL/SHM residuels pour repartir propre
    ['-wal', '-shm'].forEach(suffixe => {
      const f = cheminActif + suffixe;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    });
  } catch (e) {
    return res.status(500).json({ error: 'Echec de la restauration : ' + e.message });
  }
  res.json({ ok: true, message: "Base restauree. L'application va redemarrer." });
  setTimeout(() => process.exit(1), 300);
});

/* ---------- TRANSFERTS DE STOCK (Magasin principal <-> Depot) ---------- */
app.post('/api/transferts', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { produit_id, quantite, sens } = req.body;
  if (!produit_id || !quantite || !['vers_depot', 'vers_principal'].includes(sens)) {
    return res.status(400).json({ error: 'produit_id, quantite et sens (vers_depot|vers_principal) requis' });
  }
  const produit = db.prepare('SELECT * FROM produits WHERE id = ?').get(produit_id);
  if (!produit) return res.status(404).json({ error: 'Produit introuvable' });

  const dispo = sens === 'vers_depot' ? produit.stock : produit.stock_depot;
  if (dispo < quantite) return res.status(400).json({ error: `Stock insuffisant a l'origine (disponible : ${dispo})` });

  const tx = db.transaction(() => {
    if (sens === 'vers_depot') {
      db.prepare('UPDATE produits SET stock = stock - ?, stock_depot = stock_depot + ? WHERE id = ?').run(quantite, quantite, produit_id);
    } else {
      db.prepare('UPDATE produits SET stock_depot = stock_depot - ?, stock = stock + ? WHERE id = ?').run(quantite, quantite, produit_id);
    }
    db.prepare('INSERT INTO transferts_stock (produit_id, quantite, sens, utilisateur_nom) VALUES (?,?,?,?)')
      .run(produit_id, quantite, sens, req.session.utilisateur.nom);
  });
  tx();
  journaliser(req, 'transfert_stock', { produit_id, quantite, sens });
  res.json({ ok: true });
});

app.get('/api/transferts', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  res.json(db.prepare(`
    SELECT t.*, p.nom AS produit_nom FROM transferts_stock t
    JOIN produits p ON p.id = t.produit_id ORDER BY t.date DESC LIMIT 100
  `).all());
});

/* ---------- COMPTABILITE ---------- */
app.get('/api/comptabilite/journal', requireRole('admin'), (req, res) => {
  const debut = req.query.debut || '0000-01-01';
  const fin = req.query.fin || '9999-12-31';

  const entrees = db.prepare(`
    SELECT p.date AS date, 'Vente' AS type, ('Facture ' || f.numero) AS libelle, p.montant AS montant, p.mode AS mode
    FROM paiements p JOIN factures f ON f.id = p.facture_id
    WHERE date(p.date) BETWEEN ? AND ?
  `).all(debut, fin);

  const sorties = [
    ...db.prepare(`
      SELECT date, 'Achat stock' AS type, ('Achat #' || id) AS libelle, montant_paye AS montant, 'sortie' AS mode
      FROM achats WHERE montant_paye > 0 AND date(date) BETWEEN ? AND ?
    `).all(debut, fin),
    ...db.prepare(`
      SELECT date, 'Depense' AS type, (categorie || COALESCE(' - ' || description, '')) AS libelle, montant, 'sortie' AS mode
      FROM depenses WHERE date(date) BETWEEN ? AND ?
    `).all(debut, fin),
  ];

  const journal = [
    ...entrees.map(e => ({ ...e, sens: 'entree' })),
    ...sorties.map(s => ({ ...s, sens: 'sortie' })),
  ].sort((a, b) => new Date(a.date) - new Date(b.date));

  res.json(journal);
});

app.get('/api/comptabilite/resultat', requireRole('admin'), (req, res) => {
  const debut = req.query.debut || new Date().toISOString().slice(0, 10);
  const fin = req.query.fin || new Date().toISOString().slice(0, 10);

  const recettes = db.prepare(`SELECT COALESCE(SUM(montant),0) AS v FROM paiements WHERE date(date) BETWEEN ? AND ?`).get(debut, fin).v;
  const achatsPayes = db.prepare(`SELECT COALESCE(SUM(montant_paye),0) AS v FROM achats WHERE date(date) BETWEEN ? AND ?`).get(debut, fin).v;
  const depensesTotal = db.prepare(`SELECT COALESCE(SUM(montant),0) AS v FROM depenses WHERE date(date) BETWEEN ? AND ?`).get(debut, fin).v;
  const resultat = recettes - achatsPayes - depensesTotal;

  res.json({ debut, fin, recettes, achats_payes: achatsPayes, depenses: depensesTotal, resultat });
});

app.get('/api/comptabilite/balance', requireRole('admin'), (req, res) => {
  const totalEncaisse = db.prepare(`SELECT COALESCE(SUM(montant),0) AS v FROM paiements`).get().v;
  const totalAchatsPayes = db.prepare(`SELECT COALESCE(SUM(montant_paye),0) AS v FROM achats`).get().v;
  const totalDepenses = db.prepare(`SELECT COALESCE(SUM(montant),0) AS v FROM depenses`).get().v;
  const totalPaiementsFournisseurs = 0; // deja inclus dans montant_paye des achats
  const soldeCaisse = totalEncaisse - totalAchatsPayes - totalDepenses - totalPaiementsFournisseurs;
  const detteClients = db.prepare(`SELECT COALESCE(SUM(total - montant_paye),0) AS v FROM factures`).get().v;
  const detteFournisseurs = db.prepare(`SELECT COALESCE(SUM(quantite * prix_achat_unitaire - montant_paye),0) AS v FROM achats`).get().v;
  res.json({ total_encaisse: totalEncaisse, total_achats_payes: totalAchatsPayes, total_depenses: totalDepenses,
    solde_caisse: soldeCaisse, dette_clients: detteClients, dette_fournisseurs: detteFournisseurs });
});

/* ---------- CATEGORIES ---------- */
app.get('/api/categories', (req, res) => {
  res.json(db.prepare('SELECT * FROM categories ORDER BY nom').all());
});
app.post('/api/categories', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { nom } = req.body;
  if (!nom) return res.status(400).json({ error: 'Nom requis' });
  const info = db.prepare('INSERT INTO categories (nom) VALUES (?)').run(nom);
  res.json({ id: info.lastInsertRowid, nom });
});

/* ---------- FOURNISSEURS ---------- */
app.get('/api/fournisseurs', (req, res) => {
  const fournisseurs = db.prepare('SELECT * FROM fournisseurs ORDER BY nom').all();
  const dettes = db.prepare(`
    SELECT fournisseur_id, COALESCE(SUM(quantite * prix_achat_unitaire - montant_paye),0) AS dette
    FROM achats WHERE fournisseur_id IS NOT NULL GROUP BY fournisseur_id
  `).all();
  const detteParId = Object.fromEntries(dettes.map(d => [d.fournisseur_id, d.dette]));
  res.json(fournisseurs.map(f => ({ ...f, dette: detteParId[f.id] || 0 })));
});
app.post('/api/fournisseurs', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { nom, contact, telephone, whatsapp, adresse, ville } = req.body;
  if (!nom) return res.status(400).json({ error: 'Nom requis' });
  const info = db.prepare(
    'INSERT INTO fournisseurs (nom, contact, telephone, whatsapp, adresse, ville) VALUES (?,?,?,?,?,?)'
  ).run(nom, contact || null, telephone || null, whatsapp || null, adresse || null, ville || null);
  journaliser(req, 'creation_fournisseur', { id: info.lastInsertRowid, nom });
  res.json({ id: info.lastInsertRowid });
});
app.put('/api/fournisseurs/:id', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { nom, contact, telephone, whatsapp, adresse, ville } = req.body;
  db.prepare(`
    UPDATE fournisseurs SET nom=?, contact=?, telephone=?, whatsapp=?, adresse=?, ville=? WHERE id=?
  `).run(nom, contact || null, telephone || null, whatsapp || null, adresse || null, ville || null, req.params.id);
  res.json({ ok: true });
});
app.get('/api/fournisseurs/:id/commandes', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  res.json(db.prepare(`
    SELECT a.*, p.nom AS produit_nom FROM achats a
    JOIN produits p ON p.id = a.produit_id
    WHERE a.fournisseur_id = ? ORDER BY a.date DESC
  `).all(req.params.id));
});
// Paiement d'une dette fournisseur sur un achat precis
app.post('/api/achats/:id/paiements', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { montant } = req.body;
  const achat = db.prepare('SELECT * FROM achats WHERE id = ?').get(req.params.id);
  if (!achat) return res.status(404).json({ error: 'Achat introuvable' });
  const nouveauPaye = Math.min(achat.montant_paye + Number(montant || 0), achat.quantite * achat.prix_achat_unitaire);
  db.prepare('UPDATE achats SET montant_paye = ? WHERE id = ?').run(nouveauPaye, req.params.id);
  journaliser(req, 'paiement_fournisseur', { achat_id: req.params.id, montant });
  res.json({ ok: true });
});

/* ---------- CLIENTS ---------- */
app.get('/api/clients', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients ORDER BY nom').all();
  const cumuls = db.prepare(`
    SELECT client_id, COALESCE(SUM(total),0) AS cumul, COALESCE(SUM(total - montant_paye),0) AS dette
    FROM factures WHERE client_id IS NOT NULL GROUP BY client_id
  `).all();
  const parId = Object.fromEntries(cumuls.map(c => [c.client_id, c]));
  const parametres = db.prepare('SELECT seuil_fidelite, recompense_fidelite FROM parametres WHERE id = 1').get();
  res.json(clients.map(c => {
    const cumul = parId[c.id]?.cumul || 0;
    return {
      ...c,
      dette: parId[c.id]?.dette || 0,
      cumul_achats: cumul,
      fidele: cumul >= parametres.seuil_fidelite,
      recompense_fidelite: cumul >= parametres.seuil_fidelite ? parametres.recompense_fidelite : null
    };
  }));
});
app.post('/api/clients', (req, res) => {
  const { nom, telephone, email, adresse } = req.body;
  if (!nom) return res.status(400).json({ error: 'Nom requis' });
  const info = db.prepare(
    'INSERT INTO clients (nom, telephone, email, adresse) VALUES (?,?,?,?)'
  ).run(nom, telephone || null, email || null, adresse || null);
  res.json({ id: info.lastInsertRowid });
});
app.put('/api/clients/:id', (req, res) => {
  const { nom, telephone, email, adresse } = req.body;
  db.prepare('UPDATE clients SET nom=?, telephone=?, email=?, adresse=? WHERE id=?')
    .run(nom, telephone || null, email || null, adresse || null, req.params.id);
  res.json({ ok: true });
});
app.get('/api/clients/:id/factures', (req, res) => {
  res.json(db.prepare(`
    SELECT * FROM factures WHERE client_id = ? ORDER BY date DESC
  `).all(req.params.id));
});

/* ---------- PRODUITS ---------- */
app.get('/api/produits', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*, c.nom AS categorie_nom, f.nom AS fournisseur_nom
    FROM produits p
    LEFT JOIN categories c ON c.id = p.categorie_id
    LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
    WHERE p.actif = 1
    ORDER BY p.nom
  `).all();
  res.json(rows);
});

// Recherche produit par code-barres (scan douchette USB)
app.get('/api/produits/scan/:code', (req, res) => {
  const produit = db.prepare('SELECT * FROM produits WHERE code_barre = ? AND actif = 1').get(req.params.code);
  if (!produit) return res.status(404).json({ error: 'Aucun produit pour ce code-barres' });
  res.json(produit);
});

function genererCodeBarre(id) {
  // Pseudo-code EAN compatible CODE128 : prefixe fixe + id sur 8 chiffres
  return `200${String(id).padStart(9, '0')}`;
}

app.post('/api/produits', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const {
    nom, categorie_id, fournisseur_id, prix_achat, prix_vente, stock, seuil_alerte, code_barre,
    type_produit, isbn, auteur, editeur, classe, matiere, annee_scolaire, niveau, marque, pagination, format, couleur
  } = req.body;
  if (!nom || prix_achat == null || prix_vente == null) {
    return res.status(400).json({ error: 'nom, prix_achat et prix_vente sont requis' });
  }
  const info = db.prepare(`
    INSERT INTO produits (
      nom, categorie_id, fournisseur_id, prix_achat, prix_vente, stock, seuil_alerte, code_barre,
      type_produit, isbn, auteur, editeur, classe, matiere, annee_scolaire, niveau, marque, pagination, format, couleur
    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  `).run(
    nom, categorie_id || null, fournisseur_id || null, prix_achat, prix_vente, stock || 0, seuil_alerte || 5, code_barre || null,
    type_produit || 'general', isbn || null, auteur || null, editeur || null, classe || null, matiere || null,
    annee_scolaire || null, niveau || null, marque || null, pagination || null, format || null, couleur || null
  );
  // Genere un code-barres automatique si aucun n'a ete fourni
  if (!code_barre) {
    const genere = genererCodeBarre(info.lastInsertRowid);
    db.prepare('UPDATE produits SET code_barre = ? WHERE id = ?').run(genere, info.lastInsertRowid);
  }
  journaliser(req, 'creation_produit', { id: info.lastInsertRowid, nom });
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/produits/:id', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const {
    nom, categorie_id, fournisseur_id, prix_achat, prix_vente, seuil_alerte, code_barre,
    type_produit, isbn, auteur, editeur, classe, matiere, annee_scolaire, niveau, marque, pagination, format, couleur
  } = req.body;
  db.prepare(`
    UPDATE produits SET nom=?, categorie_id=?, fournisseur_id=?, prix_achat=?, prix_vente=?, seuil_alerte=?, code_barre=?,
      type_produit=?, isbn=?, auteur=?, editeur=?, classe=?, matiere=?, annee_scolaire=?, niveau=?, marque=?, pagination=?, format=?, couleur=?
    WHERE id=?
  `).run(
    nom, categorie_id || null, fournisseur_id || null, prix_achat, prix_vente, seuil_alerte || 5, code_barre || null,
    type_produit || 'general', isbn || null, auteur || null, editeur || null, classe || null, matiere || null,
    annee_scolaire || null, niveau || null, marque || null, pagination || null, format || null, couleur || null,
    req.params.id
  );
  journaliser(req, 'modification_produit', { id: req.params.id, nom, prix_achat, prix_vente });
  res.json({ ok: true });
});

app.delete('/api/produits/:id', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  db.prepare('UPDATE produits SET actif = 0 WHERE id = ?').run(req.params.id);
  journaliser(req, 'suppression_produit', { id: req.params.id });
  res.json({ ok: true });
});

/* ---------- ACHATS (entree en stock) ---------- */
app.post('/api/achats', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { produit_id, fournisseur_id, quantite, prix_achat_unitaire, montant_paye } = req.body;
  if (!produit_id || !quantite || prix_achat_unitaire == null) {
    return res.status(400).json({ error: 'produit_id, quantite, prix_achat_unitaire requis' });
  }
  const total = quantite * prix_achat_unitaire;
  const paye = montant_paye != null ? Math.min(montant_paye, total) : total; // paye integralement par defaut
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO achats (produit_id, fournisseur_id, quantite, prix_achat_unitaire, montant_paye)
      VALUES (?,?,?,?,?)
    `).run(produit_id, fournisseur_id || null, quantite, prix_achat_unitaire, paye);

    db.prepare(`
      UPDATE produits SET stock = stock + ?, prix_achat = ? WHERE id = ?
    `).run(quantite, prix_achat_unitaire, produit_id);
  });
  tx();
  journaliser(req, 'achat_stock', { produit_id, quantite, prix_achat_unitaire, paye });
  res.json({ ok: true });
});

app.get('/api/achats', (req, res) => {
  res.json(db.prepare(`
    SELECT a.*, p.nom AS produit_nom, (a.quantite * a.prix_achat_unitaire - a.montant_paye) AS dette
    FROM achats a JOIN produits p ON p.id = a.produit_id
    ORDER BY a.date DESC LIMIT 100
  `).all());
});

/* ---------- VENTES / FACTURATION ---------- */
// body: { client_id, mode_paiement, remise, montant_paye, lignes: [{produit_id, quantite, prix_unitaire}] }
app.post('/api/ventes', requireRole('admin', 'caissier'), (req, res) => {
  const { client_id, mode_paiement, remise, montant_paye, lignes, paiements_mixtes } = req.body;
  // paiements_mixtes (optionnel) : [{ mode, montant }] utilise quand mode_paiement === 'mixte'

  if (!Array.isArray(lignes) || lignes.length === 0) {
    return res.status(400).json({ error: 'Au moins une ligne de vente est requise' });
  }

  try {
    const result = db.transaction(() => {
      // Verification du stock disponible avant toute ecriture
      for (const l of lignes) {
        const produit = db.prepare('SELECT * FROM produits WHERE id = ?').get(l.produit_id);
        if (!produit) throw new Error(`Produit ${l.produit_id} introuvable`);
        if (produit.stock < l.quantite) {
          throw new Error(`Stock insuffisant pour "${produit.nom}" (disponible : ${produit.stock})`);
        }
      }

      const sousTotal = lignes.reduce((s, l) => s + l.quantite * l.prix_unitaire, 0);
      const total = Math.max(0, sousTotal - (remise || 0));
      const numero = genererNumeroFacture();
      const estMixte = mode_paiement === 'mixte' && Array.isArray(paiements_mixtes) && paiements_mixtes.length > 0;
      const paye = estMixte
        ? paiements_mixtes.reduce((s, p) => s + Number(p.montant || 0), 0)
        : (montant_paye != null ? montant_paye : total);
      const statut = paye >= total ? 'payee' : (paye > 0 ? 'partielle' : 'impayee');
      const caissierNom = req.session.utilisateur ? req.session.utilisateur.nom : null;

      const factureInfo = db.prepare(`
        INSERT INTO factures (numero, client_id, mode_paiement, total, montant_paye, statut, remise, caissier_nom)
        VALUES (?,?,?,?,?,?,?,?)
      `).run(numero, client_id || null, mode_paiement || 'especes', total, paye, statut, remise || 0, caissierNom);

      const factureId = factureInfo.lastInsertRowid;

      const insertLigne = db.prepare(`
        INSERT INTO facture_lignes (facture_id, produit_id, quantite, prix_unitaire, prix_achat_unitaire, total)
        VALUES (?,?,?,?,?,?)
      `);
      const updateStock = db.prepare('UPDATE produits SET stock = stock - ? WHERE id = ?');

      for (const l of lignes) {
        const produit = db.prepare('SELECT prix_achat FROM produits WHERE id = ?').get(l.produit_id);
        insertLigne.run(factureId, l.produit_id, l.quantite, l.prix_unitaire, produit.prix_achat, l.quantite * l.prix_unitaire);
        updateStock.run(l.quantite, l.produit_id);
      }

      if (estMixte) {
        const insertPaiement = db.prepare('INSERT INTO paiements (facture_id, montant, mode) VALUES (?,?,?)');
        for (const p of paiements_mixtes) {
          if (Number(p.montant) > 0) insertPaiement.run(factureId, Number(p.montant), p.mode);
        }
      } else if (paye > 0) {
        db.prepare('INSERT INTO paiements (facture_id, montant, mode) VALUES (?,?,?)')
          .run(factureId, paye, mode_paiement || 'especes');
      }

      return { factureId, numero, total, statut };
    })();

    journaliser(req, 'vente', { factureId: result.factureId, numero: result.numero, total: result.total });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/factures', (req, res) => {
  const rows = db.prepare(`
    SELECT f.*, c.nom AS client_nom
    FROM factures f LEFT JOIN clients c ON c.id = f.client_id
    ORDER BY f.date DESC LIMIT 200
  `).all();
  res.json(rows);
});

app.get('/api/factures/:id', (req, res) => {
  const facture = db.prepare(`
    SELECT f.*, c.nom AS client_nom, c.telephone AS client_telephone
    FROM factures f LEFT JOIN clients c ON c.id = f.client_id
    WHERE f.id = ?
  `).get(req.params.id);
  if (!facture) return res.status(404).json({ error: 'Facture introuvable' });
  const lignes = db.prepare(`
    SELECT fl.*, p.nom AS produit_nom
    FROM facture_lignes fl JOIN produits p ON p.id = fl.produit_id
    WHERE fl.facture_id = ?
  `).all(req.params.id);
  const paiements = db.prepare(`
    SELECT * FROM paiements WHERE facture_id = ? ORDER BY date ASC
  `).all(req.params.id);
  res.json({ ...facture, lignes, paiements });
});

// Ajout d'un paiement complementaire sur une facture partielle/impayee
app.post('/api/factures/:id/paiements', requireRole('admin', 'caissier'), (req, res) => {
  const { montant, mode } = req.body;
  const facture = db.prepare('SELECT * FROM factures WHERE id = ?').get(req.params.id);
  if (!facture) return res.status(404).json({ error: 'Facture introuvable' });

  const tx = db.transaction(() => {
    db.prepare('INSERT INTO paiements (facture_id, montant, mode) VALUES (?,?,?)')
      .run(req.params.id, montant, mode || facture.mode_paiement);
    const nouveauPaye = facture.montant_paye + montant;
    const statut = nouveauPaye >= facture.total ? 'payee' : 'partielle';
    db.prepare('UPDATE factures SET montant_paye = ?, statut = ? WHERE id = ?')
      .run(nouveauPaye, statut, req.params.id);
  });
  tx();
  journaliser(req, 'paiement_facture', { facture_id: req.params.id, montant });
  res.json({ ok: true });
});

/* ---------- RETOURS ---------- */
app.post('/api/retours', requireRole('admin', 'caissier'), (req, res) => {
  const { facture_id, produit_id, quantite, motif } = req.body;
  if (!produit_id || !quantite) return res.status(400).json({ error: 'produit_id et quantite requis' });
  const tx = db.transaction(() => {
    db.prepare('INSERT INTO retours (facture_id, produit_id, quantite, motif) VALUES (?,?,?,?)')
      .run(facture_id || null, produit_id, quantite, motif || null);
    db.prepare('UPDATE produits SET stock = stock + ? WHERE id = ?').run(quantite, produit_id);
  });
  tx();
  journaliser(req, 'retour_produit', { facture_id, produit_id, quantite, motif });
  res.json({ ok: true });
});

/* ---------- DEPENSES ---------- */
app.get('/api/depenses', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  res.json(db.prepare('SELECT * FROM depenses ORDER BY date DESC LIMIT 200').all());
});
app.post('/api/depenses', requireRole('admin', 'gestionnaire_stock'), (req, res) => {
  const { categorie, description, montant } = req.body;
  if (!categorie || montant == null) return res.status(400).json({ error: 'categorie et montant requis' });
  const info = db.prepare('INSERT INTO depenses (categorie, description, montant) VALUES (?,?,?)')
    .run(categorie, description || null, montant);
  journaliser(req, 'creation_depense', { categorie, montant });
  res.json({ id: info.lastInsertRowid });
});
app.delete('/api/depenses/:id', requireRole('admin'), (req, res) => {
  db.prepare('DELETE FROM depenses WHERE id = ?').run(req.params.id);
  journaliser(req, 'suppression_depense', { id: req.params.id });
  res.json({ ok: true });
});

/* ---------- PARAMETRES BOUTIQUE ---------- */
app.get('/api/parametres', (req, res) => {
  res.json(db.prepare('SELECT * FROM parametres WHERE id = 1').get());
});
app.put('/api/parametres', requireRole('admin'), (req, res) => {
  const { nom_boutique, adresse, telephone, whatsapp, email, numero_fiscal, logo, seuil_fidelite, recompense_fidelite } = req.body;
  db.prepare(`
    UPDATE parametres SET nom_boutique=?, adresse=?, telephone=?, whatsapp=?, email=?, numero_fiscal=?, logo=?, seuil_fidelite=?, recompense_fidelite=?
    WHERE id = 1
  `).run(nom_boutique, adresse || null, telephone || null, whatsapp || null, email || null, numero_fiscal || null, logo || null,
         seuil_fidelite || 100000, recompense_fidelite || null);
  journaliser(req, 'modification_parametres', {});
  res.json({ ok: true });
});

/* ---------- RAPPORTS ---------- */
app.get('/api/rapports/jour', (req, res) => {
  const jour = req.query.date || today();
  const row = db.prepare(`
    SELECT COALESCE(SUM(total),0) AS recette, COUNT(*) AS nb_factures
    FROM factures WHERE date(date) = ?
  `).get(jour);

  const benefice = db.prepare(`
    SELECT COALESCE(SUM((fl.prix_unitaire - fl.prix_achat_unitaire) * fl.quantite),0) AS benefice
    FROM facture_lignes fl
    JOIN factures f ON f.id = fl.facture_id
    WHERE date(f.date) = ?
  `).get(jour);

  res.json({ date: jour, recette: row.recette, nb_factures: row.nb_factures, benefice: benefice.benefice });
});

app.get('/api/rapports/top-produits', (req, res) => {
  res.json(db.prepare(`
    SELECT p.nom, SUM(fl.quantite) AS quantite_vendue, SUM(fl.total) AS ca
    FROM facture_lignes fl JOIN produits p ON p.id = fl.produit_id
    GROUP BY p.id ORDER BY quantite_vendue DESC LIMIT 10
  `).all());
});

app.get('/api/rapports/stock-faible', (req, res) => {
  res.json(db.prepare(`
    SELECT * FROM produits WHERE actif = 1 AND stock <= seuil_alerte ORDER BY stock ASC
  `).all());
});

/* ---------- DASHBOARD ---------- */
app.get('/api/dashboard', (req, res) => {
  const semaineDebut = new Date();
  semaineDebut.setDate(semaineDebut.getDate() - 6); // 7 derniers jours glissants, aujourd'hui inclus
  const semaineDebutStr = semaineDebut.toISOString().slice(0, 10);

  const moisDebut = today().slice(0, 7) + '-01';

  const caJour = db.prepare(`SELECT COALESCE(SUM(total),0) AS v FROM factures WHERE date(date) = ?`).get(today()).v;
  const caSemaine = db.prepare(`SELECT COALESCE(SUM(total),0) AS v FROM factures WHERE date(date) >= ?`).get(semaineDebutStr).v;
  const caMois = db.prepare(`SELECT COALESCE(SUM(total),0) AS v FROM factures WHERE date(date) >= ?`).get(moisDebut).v;

  const beneficeRequete = (depuis) => db.prepare(`
    SELECT COALESCE(SUM((fl.prix_unitaire - fl.prix_achat_unitaire) * fl.quantite),0) AS v
    FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
    WHERE date(f.date) >= ?
  `).get(depuis).v;
  const beneficeJour = db.prepare(`
    SELECT COALESCE(SUM((fl.prix_unitaire - fl.prix_achat_unitaire) * fl.quantite),0) AS v
    FROM facture_lignes fl JOIN factures f ON f.id = fl.facture_id
    WHERE date(f.date) = ?
  `).get(today()).v;
  const beneficeMois = beneficeRequete(moisDebut);

  const depensesMois = db.prepare(`SELECT COALESCE(SUM(montant),0) AS v FROM depenses WHERE date(date) >= ?`).get(moisDebut).v;
  const beneficeReelMois = beneficeMois - depensesMois;

  const nbFacturesMois = db.prepare(`SELECT COUNT(*) AS n FROM factures WHERE date(date) >= ?`).get(moisDebut).n;
  const nbClients = db.prepare(`SELECT COUNT(*) AS n FROM clients`).get().n;

  const topProduits = db.prepare(`
    SELECT p.nom, SUM(fl.quantite) AS quantite_vendue, SUM(fl.total) AS ca
    FROM facture_lignes fl JOIN produits p ON p.id = fl.produit_id
    GROUP BY p.id ORDER BY quantite_vendue DESC LIMIT 5
  `).all();

  const stockFaible = db.prepare(`
    SELECT nom, stock, seuil_alerte FROM produits WHERE actif = 1 AND stock <= seuil_alerte ORDER BY stock ASC
  `).all();

  // Evolution des 7 derniers jours (pour le graphique)
  const evolution = db.prepare(`
    SELECT date(date) AS jour, COALESCE(SUM(total),0) AS ca
    FROM factures WHERE date(date) >= ?
    GROUP BY date(date)
  `).all(semaineDebutStr);
  const parJour = Object.fromEntries(evolution.map(e => [e.jour, e.ca]));
  const evolution7j = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const jour = d.toISOString().slice(0, 10);
    evolution7j.push({ jour, ca: parJour[jour] || 0 });
  }

  res.json({
    ca_jour: caJour, ca_semaine: caSemaine, ca_mois: caMois,
    benefice_jour: beneficeJour, benefice_mois: beneficeMois,
    depenses_mois: depensesMois, benefice_reel_mois: beneficeReelMois,
    nb_factures_mois: nbFacturesMois, nb_clients: nbClients,
    top_produits: topProduits, stock_faible: stockFaible,
    evolution_7j: evolution7j
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Librairie app demarree sur le port ${PORT}`));
