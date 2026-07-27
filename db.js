const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// DB_DIR pointe vers le volume persistant sur Railway (monte sur /data).
// En local, le fichier est simplement cree a cote de ce script.
const dbDir = process.env.DB_DIR || __dirname;
if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });

const db = new Database(path.join(dbDir, 'librairie.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS fournisseurs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  contact TEXT,
  telephone TEXT,
  whatsapp TEXT,
  adresse TEXT,
  ville TEXT
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  telephone TEXT,
  email TEXT,
  adresse TEXT
);

CREATE TABLE IF NOT EXISTS produits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  categorie_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  fournisseur_id INTEGER REFERENCES fournisseurs(id) ON DELETE SET NULL,
  prix_achat REAL NOT NULL DEFAULT 0,
  prix_vente REAL NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  seuil_alerte INTEGER NOT NULL DEFAULT 5,
  actif INTEGER NOT NULL DEFAULT 1,
  code_barre TEXT,
  type_produit TEXT NOT NULL DEFAULT 'general', -- general | livre | cahier | accessoire
  isbn TEXT,
  auteur TEXT,
  editeur TEXT,
  classe TEXT,
  matiere TEXT,
  annee_scolaire TEXT,
  niveau TEXT,
  marque TEXT,
  pagination INTEGER,
  format TEXT,
  couleur TEXT,
  stock_depot INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS transferts_stock (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produit_id INTEGER NOT NULL REFERENCES produits(id),
  quantite INTEGER NOT NULL,
  sens TEXT NOT NULL, -- vers_depot | vers_principal
  utilisateur_nom TEXT,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS achats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  produit_id INTEGER NOT NULL REFERENCES produits(id),
  fournisseur_id INTEGER REFERENCES fournisseurs(id),
  quantite INTEGER NOT NULL,
  prix_achat_unitaire REAL NOT NULL,
  montant_paye REAL NOT NULL DEFAULT 0,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS factures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  numero TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL DEFAULT (datetime('now')),
  client_id INTEGER REFERENCES clients(id),
  mode_paiement TEXT NOT NULL DEFAULT 'especes',
  total REAL NOT NULL DEFAULT 0,
  montant_paye REAL NOT NULL DEFAULT 0,
  statut TEXT NOT NULL DEFAULT 'payee',
  remise REAL NOT NULL DEFAULT 0,
  caissier_nom TEXT
);

CREATE TABLE IF NOT EXISTS facture_lignes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
  produit_id INTEGER NOT NULL REFERENCES produits(id),
  quantite INTEGER NOT NULL,
  prix_unitaire REAL NOT NULL,
  prix_achat_unitaire REAL NOT NULL,
  total REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS paiements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facture_id INTEGER NOT NULL REFERENCES factures(id) ON DELETE CASCADE,
  montant REAL NOT NULL,
  mode TEXT NOT NULL,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS retours (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  facture_id INTEGER REFERENCES factures(id),
  produit_id INTEGER NOT NULL REFERENCES produits(id),
  quantite INTEGER NOT NULL,
  motif TEXT,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS utilisateurs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  identifiant TEXT NOT NULL UNIQUE,
  mot_de_passe_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'caissier', -- admin | gestionnaire_stock | caissier
  photo TEXT,
  question_secrete TEXT,
  reponse_secrete_hash TEXT,
  actif INTEGER NOT NULL DEFAULT 1,
  cree_le TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS historique (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  utilisateur_id INTEGER REFERENCES utilisateurs(id),
  utilisateur_nom TEXT,
  action TEXT NOT NULL,
  details TEXT,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS depenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  categorie TEXT NOT NULL,
  description TEXT,
  montant REAL NOT NULL,
  date TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS parametres (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nom_boutique TEXT NOT NULL DEFAULT 'Ma Librairie',
  adresse TEXT,
  telephone TEXT,
  whatsapp TEXT,
  email TEXT,
  numero_fiscal TEXT,
  logo TEXT,
  seuil_fidelite REAL NOT NULL DEFAULT 100000,
  recompense_fidelite TEXT DEFAULT '5% de reduction'
);
`);

// Seed des parametres boutique (une seule ligne, id=1)
const nbParametres = db.prepare('SELECT COUNT(*) AS n FROM parametres').get().n;
if (nbParametres === 0) {
  db.prepare('INSERT INTO parametres (id, nom_boutique) VALUES (1, ?)').run('Ma Librairie');
}

// Migrations legeres : ajoute les colonnes manquantes si la base existait deja (version Phase 1)
function colonneExiste(table, colonne) {
  return db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === colonne);
}
function ajouterColonneSiAbsente(table, colonne, definition) {
  if (!colonneExiste(table, colonne)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${colonne} ${definition}`);
  }
}
ajouterColonneSiAbsente('fournisseurs', 'whatsapp', 'TEXT');
ajouterColonneSiAbsente('fournisseurs', 'adresse', 'TEXT');
ajouterColonneSiAbsente('fournisseurs', 'ville', 'TEXT');
ajouterColonneSiAbsente('clients', 'adresse', 'TEXT');
ajouterColonneSiAbsente('achats', 'montant_paye', 'REAL NOT NULL DEFAULT 0');
ajouterColonneSiAbsente('produits', 'code_barre', 'TEXT');
ajouterColonneSiAbsente('factures', 'caissier_nom', 'TEXT');
ajouterColonneSiAbsente('produits', 'type_produit', "TEXT NOT NULL DEFAULT 'general'");
ajouterColonneSiAbsente('produits', 'isbn', 'TEXT');
ajouterColonneSiAbsente('produits', 'auteur', 'TEXT');
ajouterColonneSiAbsente('produits', 'editeur', 'TEXT');
ajouterColonneSiAbsente('produits', 'classe', 'TEXT');
ajouterColonneSiAbsente('produits', 'matiere', 'TEXT');
ajouterColonneSiAbsente('produits', 'annee_scolaire', 'TEXT');
ajouterColonneSiAbsente('produits', 'niveau', 'TEXT');
ajouterColonneSiAbsente('produits', 'marque', 'TEXT');
ajouterColonneSiAbsente('produits', 'pagination', 'INTEGER');
ajouterColonneSiAbsente('produits', 'format', 'TEXT');
ajouterColonneSiAbsente('produits', 'couleur', 'TEXT');
ajouterColonneSiAbsente('produits', 'stock_depot', 'INTEGER NOT NULL DEFAULT 0');

// Seed minimal (une categorie par defaut) si la base est vide
const nbCategories = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
if (nbCategories === 0) {
  db.prepare('INSERT INTO categories (nom) VALUES (?)').run('Fournitures scolaires');
}

// Seed d'un compte administrateur par defaut si aucun utilisateur n'existe
const nbUtilisateurs = db.prepare('SELECT COUNT(*) AS n FROM utilisateurs').get().n;
if (nbUtilisateurs === 0) {
  const bcrypt = require('bcryptjs');
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare(`
    INSERT INTO utilisateurs (nom, identifiant, mot_de_passe_hash, role)
    VALUES (?,?,?,?)
  `).run('Administrateur', 'admin', hash, 'admin');
  console.log("Compte admin cree -> identifiant: admin / mot de passe: admin123 (a changer immediatement)");
}

module.exports = db;
