const fmt = (n) => Math.round(n).toLocaleString('fr-FR') + ' FCFA';

let produits = [];
let categories = [];
let fournisseurs = [];
let clients = [];
let parametresBoutique = {};
let panier = []; // {produit_id, nom, prix_unitaire, quantite, stock_dispo}

/* ---------------- NAVIGATION ---------------- */
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
    if (btn.dataset.tab === 'stock') chargerStock();
    if (btn.dataset.tab === 'achats') chargerAchats();
    if (btn.dataset.tab === 'factures') chargerFactures();
    if (btn.dataset.tab === 'rapports') chargerRapports();
    if (btn.dataset.tab === 'dashboard') chargerDashboard();
    if (btn.dataset.tab === 'utilisateurs') chargerUtilisateurs();
    if (btn.dataset.tab === 'clients') chargerClients();
    if (btn.dataset.tab === 'fournisseurs') chargerFournisseurs();
    if (btn.dataset.tab === 'depenses') chargerDepenses();
    if (btn.dataset.tab === 'parametres') chargerParametres();
    if (btn.dataset.tab === 'comptabilite') chargerComptabilite();
  });
});

/* ---------------- SCAN CODE-BARRES (douchette USB = clavier) ---------------- */
document.getElementById('scanCodeBarre').addEventListener('keydown', async (e) => {
  if (e.key !== 'Enter') return;
  const code = e.target.value.trim();
  e.target.value = '';
  if (!code) return;
  try {
    const res = await fetch(`/api/produits/scan/${encodeURIComponent(code)}`);
    if (!res.ok) { alert('Aucun produit pour ce code-barres.'); return; }
    const produit = await res.json();
    ajouterAuPanier(produit.id);
  } catch { /* ignore */ }
});

function majHorloge(){
  document.getElementById('clock').textContent = new Date().toLocaleString('fr-FR', {
    weekday:'short', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit'
  });
}
majHorloge();
setInterval(majHorloge, 30000);

/* ---------------- CHARGEMENT INITIAL ---------------- */
async function chargerReferentiels(){
  [produits, categories, fournisseurs, clients, parametresBoutique] = await Promise.all([
    fetch('/api/produits').then(r=>r.json()),
    fetch('/api/categories').then(r=>r.json()),
    fetch('/api/fournisseurs').then(r=>r.json()),
    fetch('/api/clients').then(r=>r.json()),
    fetch('/api/parametres').then(r=>r.json()),
  ]);
  remplirSelectsCommuns();
  afficherProduitsVente();
}

function remplirSelectsCommuns(){
  const clientSelect = document.getElementById('clientSelect');
  clientSelect.innerHTML = '<option value="">Client de passage</option>' +
    clients.map(c => `<option value="${c.id}">${c.nom}</option>`).join('');

  const options = ['npCategorie', 'achatFournisseur', 'npFournisseur'];
  document.getElementById('npCategorie').innerHTML =
    categories.map(c => `<option value="${c.id}">${c.nom}</option>`).join('') || '<option value="">Aucune</option>';
  const foOpts = '<option value="">—</option>' + fournisseurs.map(f => `<option value="${f.id}">${f.nom}</option>`).join('');
  document.getElementById('npFournisseur').innerHTML = foOpts;
  document.getElementById('achatFournisseur').innerHTML = foOpts;

  document.getElementById('achatProduit').innerHTML =
    produits.map(p => `<option value="${p.id}">${p.nom} (stock: ${p.stock})</option>`).join('');
}

/* ---------------- VENTE : liste produits ---------------- */
function afficherProduitsVente(filtre=''){
  const zone = document.getElementById('listeProduits');
  const f = filtre.trim().toLowerCase();
  const liste = produits.filter(p => p.nom.toLowerCase().includes(f));
  zone.innerHTML = liste.map(p => `
    <div class="produit-carte" data-id="${p.id}">
      <div class="nom">${p.nom}</div>
      <div class="prix">${fmt(p.prix_vente)}</div>
      <span class="stock-tag ${p.stock <= p.seuil_alerte ? 'faible' : ''}">${p.stock} en stock</span>
    </div>
  `).join('') || '<p class="muted">Aucun produit.</p>';

  zone.querySelectorAll('.produit-carte').forEach(el => {
    el.addEventListener('click', () => ajouterAuPanier(Number(el.dataset.id)));
  });
}

document.getElementById('rechercheProduit').addEventListener('input', (e) => {
  afficherProduitsVente(e.target.value);
});

/* ---------------- PANIER ---------------- */
function ajouterAuPanier(produitId){
  const p = produits.find(x => x.id === produitId);
  if (!p) return;
  const ligne = panier.find(l => l.produit_id === produitId);
  const qteActuelle = ligne ? ligne.quantite : 0;
  if (qteActuelle + 1 > p.stock){
    afficherMessageVente(`Stock insuffisant pour "${p.nom}" (disponible : ${p.stock})`, true);
    return;
  }
  if (ligne){
    ligne.quantite += 1;
  } else {
    panier.push({ produit_id: p.id, nom: p.nom, prix_unitaire: p.prix_vente, quantite: 1, stock_dispo: p.stock });
  }
  afficherPanier();
}

function changerQuantite(produitId, delta){
  const ligne = panier.find(l => l.produit_id === produitId);
  if (!ligne) return;
  const nouvelleQte = ligne.quantite + delta;
  if (nouvelleQte <= 0){
    panier = panier.filter(l => l.produit_id !== produitId);
  } else if (nouvelleQte > ligne.stock_dispo){
    afficherMessageVente(`Stock insuffisant (disponible : ${ligne.stock_dispo})`, true);
    return;
  } else {
    ligne.quantite = nouvelleQte;
  }
  afficherPanier();
}

function afficherPanier(){
  const zone = document.getElementById('panierLignes');
  if (panier.length === 0){
    zone.innerHTML = '<p class="muted vide-msg">Aucun article. Touchez un produit pour l\'ajouter.</p>';
  } else {
    zone.innerHTML = panier.map(l => `
      <div class="ligne-panier">
        <div class="info">
          <div class="nom">${l.nom}</div>
          <div class="muted">${fmt(l.prix_unitaire)} / unité</div>
        </div>
        <div class="qte-controls">
          <button data-id="${l.produit_id}" data-d="-1">−</button>
          <span>${l.quantite}</span>
          <button data-id="${l.produit_id}" data-d="1">+</button>
        </div>
        <div class="total-ligne">${fmt(l.prix_unitaire * l.quantite)}</div>
        <span class="retirer" data-retirer="${l.produit_id}">✕</span>
      </div>
    `).join('');

    zone.querySelectorAll('[data-d]').forEach(btn => {
      btn.addEventListener('click', () => changerQuantite(Number(btn.dataset.id), Number(btn.dataset.d)));
    });
    zone.querySelectorAll('[data-retirer]').forEach(btn => {
      btn.addEventListener('click', () => {
        panier = panier.filter(l => l.produit_id !== Number(btn.dataset.retirer));
        afficherPanier();
      });
    });
  }
  majTotaux();
}

function majTotaux(){
  const sousTotal = panier.reduce((s,l) => s + l.prix_unitaire * l.quantite, 0);
  const remise = Number(document.getElementById('remiseInput').value) || 0;
  const total = Math.max(0, sousTotal - remise);
  document.getElementById('sousTotal').textContent = fmt(sousTotal);
  document.getElementById('totalFinal').textContent = fmt(total);
  document.getElementById('montantPaye').placeholder = `= ${fmt(total)} si laissé vide`;
}
document.getElementById('remiseInput').addEventListener('input', majTotaux);

function afficherMessageVente(msg, erreur=false){
  const el = document.getElementById('venteMessage');
  el.textContent = msg;
  el.className = 'message ' + (erreur ? 'erreur' : 'succes');
}

/* ---------------- VALIDATION VENTE ---------------- */
document.getElementById('modePaiement').addEventListener('change', (e) => {
  document.getElementById('champsPaiementMixte').style.display = e.target.value === 'mixte' ? 'flex' : 'none';
});

document.getElementById('btnValiderVente').addEventListener('click', async () => {
  if (panier.length === 0){
    afficherMessageVente('Le panier est vide.', true);
    return;
  }
  const remise = Number(document.getElementById('remiseInput').value) || 0;
  const montantPayeInput = document.getElementById('montantPaye').value;
  const modePaiement = document.getElementById('modePaiement').value;
  const body = {
    client_id: document.getElementById('clientSelect').value || null,
    mode_paiement: modePaiement,
    remise,
    montant_paye: montantPayeInput === '' ? null : Number(montantPayeInput),
    lignes: panier.map(l => ({ produit_id: l.produit_id, quantite: l.quantite, prix_unitaire: l.prix_unitaire }))
  };
  if (modePaiement === 'mixte'){
    body.paiements_mixtes = [
      { mode: 'especes', montant: Number(document.getElementById('mixteEspeces').value) || 0 },
      { mode: 'mobile_money', montant: Number(document.getElementById('mixteMobile').value) || 0 },
    ];
  }

  // Si hors-ligne, on met la vente en file d'attente locale au lieu d'appeler le serveur
  if (!navigator.onLine){
    mettreVenteEnAttente(body);
    jouerSon('succes');
    afficherMessageVente('Hors-ligne : vente enregistrée localement, sera synchronisée au retour de la connexion.');
    panier = [];
    document.getElementById('remiseInput').value = 0;
    document.getElementById('montantPaye').value = '';
    afficherPanier();
    return;
  }

  let res, data;
  try {
    res = await fetch('/api/ventes', {
      method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)
    });
    data = await res.json();
  } catch {
    // Echec reseau au moment de l'envoi -> mise en file hors-ligne egalement
    mettreVenteEnAttente(body);
    jouerSon('succes');
    afficherMessageVente('Connexion perdue : vente enregistrée localement, sera synchronisée automatiquement.');
    panier = [];
    afficherPanier();
    return;
  }
  if (!res.ok){
    jouerSon('erreur');
    afficherMessageVente(data.error || 'Erreur lors de la vente.', true);
    return;
  }

  jouerSon('succes');
  const facture = await fetch(`/api/factures/${data.factureId}`).then(r=>r.json());
  afficherRecu(facture, true);

  panier = [];
  document.getElementById('remiseInput').value = 0;
  document.getElementById('montantPaye').value = '';
  afficherPanier();
  afficherMessageVente('');
  await chargerReferentiels();
});

/* ---------------- MODE HORS-LIGNE (ventes en file d'attente) ---------------- */
const CLE_VENTES_ATTENTE = 'ml_ventes_en_attente';
function mettreVenteEnAttente(body){
  const file = JSON.parse(localStorage.getItem(CLE_VENTES_ATTENTE) || '[]');
  file.push(body);
  localStorage.setItem(CLE_VENTES_ATTENTE, JSON.stringify(file));
  majIndicateurConnexion();
}
async function synchroniserVentesEnAttente(){
  const file = JSON.parse(localStorage.getItem(CLE_VENTES_ATTENTE) || '[]');
  if (!file.length) return;
  const restantes = [];
  for (const body of file){
    try {
      const res = await fetch('/api/ventes', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
      if (!res.ok) restantes.push(body); // on retentera plus tard (ex: stock insuffisant entre-temps)
    } catch {
      restantes.push(body); // toujours hors-ligne, on garde en file
    }
  }
  localStorage.setItem(CLE_VENTES_ATTENTE, JSON.stringify(restantes));
  if (restantes.length < file.length) await chargerReferentiels();
  majIndicateurConnexion();
}
window.addEventListener('online', synchroniserVentesEnAttente);

function majIndicateurConnexion(){
  const el = document.getElementById('indicateurConnexion');
  if (!el) return;
  const enAttente = JSON.parse(localStorage.getItem(CLE_VENTES_ATTENTE) || '[]').length;
  if (!navigator.onLine){
    el.textContent = '🔴'; el.title = 'Hors ligne';
  } else if (enAttente > 0){
    el.textContent = '🟡'; el.title = `En ligne — ${enAttente} vente(s) en attente de synchronisation`;
  } else {
    el.textContent = '🟢'; el.title = 'Connecté';
  }
}
window.addEventListener('online', majIndicateurConnexion);
window.addEventListener('offline', majIndicateurConnexion);

/* ---------------- NOTIFICATIONS SONORES ---------------- */
function jouerSon(type){
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = type === 'succes' ? 880 : (type === 'alerte' ? 660 : 220);
    gain.gain.value = 0.08;
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, type === 'erreur' ? 350 : 150);
  } catch { /* audio non disponible, on ignore silencieusement */ }
}

/* ---------------- MODE SOMBRE ---------------- */
function appliquerModeSombre(actif){
  document.body.classList.toggle('mode-sombre', actif);
  localStorage.setItem('ml_mode_sombre', actif ? '1' : '0');
}
document.getElementById('btnModeSombre').addEventListener('click', () => {
  appliquerModeSombre(!document.body.classList.contains('mode-sombre'));
});
appliquerModeSombre(localStorage.getItem('ml_mode_sombre') === '1');

/* ---------------- DECONNEXION AUTOMATIQUE APRES INACTIVITE ---------------- */
let minuteurInactivite;
function reinitialiserMinuteurInactivite(){
  clearTimeout(minuteurInactivite);
  if (!utilisateurCourant) return;
  minuteurInactivite = setTimeout(async () => {
    await fetch('/api/logout', { method: 'POST' });
    alert('Déconnecté automatiquement après 15 minutes d\'inactivité.');
    location.reload();
  }, 15 * 60 * 1000);
}
['click','keydown','touchstart'].forEach(evt => document.addEventListener(evt, reinitialiserMinuteurInactivite));

/* ---------------- RECU ---------------- */
function afficherRecu(f, imprimerAuto=false){
  const p = parametresBoutique || {};
  document.getElementById('recuNomBoutique').textContent = p.nom_boutique || 'Ma Librairie';
  const infos = [p.adresse, p.telephone, p.whatsapp ? `WhatsApp ${p.whatsapp}` : null, p.email, p.numero_fiscal ? `NIF ${p.numero_fiscal}` : null]
    .filter(Boolean).join(' · ');
  document.getElementById('recuInfosBoutique').textContent = infos;
  const logoEl = document.getElementById('recuLogo');
  if (p.logo){ logoEl.src = p.logo; logoEl.style.display = 'block'; } else { logoEl.style.display = 'none'; }

  document.getElementById('recuNumero').textContent = f.numero;
  document.getElementById('recuDate').textContent = new Date(f.date).toLocaleString('fr-FR');
  document.getElementById('recuClient').textContent = f.client_nom || 'Client de passage';
  document.getElementById('recuCaissier').textContent = f.caissier_nom || '—';
  document.getElementById('recuLignes').innerHTML = f.lignes.map(l => `
    <tr><td>${l.produit_nom}</td><td>${l.quantite}</td><td>${fmt(l.prix_unitaire)}</td><td>${fmt(l.total)}</td></tr>
  `).join('');
  const sousTotal = f.total + f.remise;
  document.getElementById('recuSousTotal').textContent = fmt(sousTotal);
  document.getElementById('recuRemise').textContent = fmt(f.remise);
  document.getElementById('recuTotal').textContent = fmt(f.total);
  document.getElementById('recuPaye').textContent = fmt(f.montant_paye);
  document.getElementById('recuMode').textContent = f.mode_paiement.replace('_',' ');
  document.getElementById('recuTampon').textContent =
    f.statut === 'payee' ? 'PAYÉ' : (f.statut === 'partielle' ? 'PARTIEL' : 'IMPAYÉ');

  const zoneQr = document.getElementById('recuQrCode');
  zoneQr.innerHTML = '';
  if (window.QRCode){
    new QRCode(zoneQr, { text: `Facture ${f.numero} - ${fmt(f.total)}`, width: 90, height: 90 });
  }

  document.getElementById('modaleFacture').style.display = 'flex';

  if (imprimerAuto){
    setTimeout(() => window.print(), 300);
  }
}
document.getElementById('btnImprimerRecu').addEventListener('click', () => {
  window.print();
});
document.getElementById('btnFermerRecu').addEventListener('click', () => {
  document.getElementById('modaleFacture').style.display = 'none';
});

/* ---------------- STOCK ---------------- */
async function chargerStock(){
  produits = await fetch('/api/produits').then(r=>r.json());
  afficherTableStock(produits);
}

function afficherTableStock(liste){
  const corps = document.querySelector('#tableStock tbody');
  corps.innerHTML = liste.map(p => `
    <tr>
      <td>${p.nom}</td>
      <td>${p.categorie_nom || '—'}</td>
      <td class="muted">${p.code_barre || '—'}</td>
      <td>${fmt(p.prix_achat)}</td>
      <td>${fmt(p.prix_vente)}</td>
      <td>${fmt(p.prix_vente - p.prix_achat)}</td>
      <td>${p.stock}</td>
      <td>${p.stock_depot || 0}</td>
      <td>
        <button class="btn-lien" data-etiquette="${p.id}">🏷️ Étiquette</button>
        <button class="btn-lien" data-transfert="${p.id}">🔄 Transférer</button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="9" class="muted">Aucun produit trouvé.</td></tr>';

  corps.querySelectorAll('[data-etiquette]').forEach(btn => {
    btn.addEventListener('click', () => ouvrirEtiquette(Number(btn.dataset.etiquette)));
  });
  corps.querySelectorAll('[data-transfert]').forEach(btn => {
    btn.addEventListener('click', () => ouvrirTransfert(Number(btn.dataset.transfert)));
  });

  const alertes = produits.filter(p => p.stock <= p.seuil_alerte);
  const zoneAlerte = document.getElementById('alerteStock');
  if (alertes.length){
    zoneAlerte.style.display = 'block';
    zoneAlerte.textContent = `⚠ Stock faible : ${alertes.map(a=>a.nom).join(', ')}`;
  } else {
    zoneAlerte.style.display = 'none';
  }
}

let produitTransfertCourant = null;
function ouvrirTransfert(produitId){
  const p = produits.find(x => x.id === produitId);
  if (!p) return;
  produitTransfertCourant = p;
  document.getElementById('transfertNomProduit').textContent =
    `${p.nom} — Magasin : ${p.stock} · Dépôt : ${p.stock_depot || 0}`;
  document.getElementById('transfertQuantite').value = 1;
  document.getElementById('transfertMessage').textContent = '';
  document.getElementById('modaleTransfert').style.display = 'flex';
}
document.getElementById('btnFermerTransfert').addEventListener('click', () => {
  document.getElementById('modaleTransfert').style.display = 'none';
});
document.getElementById('btnConfirmerTransfert').addEventListener('click', async () => {
  const msg = document.getElementById('transfertMessage');
  const body = {
    produit_id: produitTransfertCourant.id,
    quantite: Number(document.getElementById('transfertQuantite').value) || 0,
    sens: document.getElementById('transfertSens').value,
  };
  const res = await fetch('/api/transferts', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  document.getElementById('modaleTransfert').style.display = 'none';
  await chargerStock();
});

document.getElementById('rechercheStock').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  if (!q){ afficherTableStock(produits); return; }
  const filtres = produits.filter(p =>
    [p.nom, p.code_barre, p.isbn, p.auteur, p.categorie_nom, p.classe]
      .some(v => (v || '').toLowerCase().includes(q))
  );
  afficherTableStock(filtres);
});

/* ---------- Import Excel ---------- */
document.getElementById('inputImportProduits').addEventListener('change', async (e) => {
  const fichier = e.target.files[0];
  if (!fichier) return;
  const msg = document.getElementById('importMessage');
  const formData = new FormData();
  formData.append('fichier', fichier);
  const res = await fetch('/api/produits/import', { method: 'POST', body: formData });
  const data = await res.json();
  e.target.value = '';
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = `${data.importes} produit(s) importé(s).` + (data.erreurs.length ? ` ${data.erreurs.length} ligne(s) ignorée(s).` : '');
  msg.className = 'message succes';
  await chargerReferentiels();
  await chargerStock();
});

function ouvrirEtiquette(produitId){
  const p = produits.find(x => x.id === produitId);
  if (!p) return;
  document.getElementById('etiquetteNom').textContent = p.nom;
  document.getElementById('etiquettePrix').textContent = fmt(p.prix_vente);
  if (window.JsBarcode && p.code_barre){
    try {
      JsBarcode('#etiquetteBarcode', p.code_barre, { format: 'CODE128', width: 2, height: 50, fontSize: 14 });
    } catch { /* code invalide, on ignore le rendu du code-barres */ }
  }
  document.getElementById('modaleEtiquette').style.display = 'flex';
}
document.getElementById('btnFermerEtiquette').addEventListener('click', () => {
  document.getElementById('modaleEtiquette').style.display = 'none';
});
document.getElementById('btnImprimerEtiquette').addEventListener('click', () => window.print());

document.getElementById('btnOuvrirNouveauProduit').addEventListener('click', () => {
  document.getElementById('formNouveauProduit').style.display = 'block';
});
document.getElementById('btnAnnulerProduit').addEventListener('click', () => {
  document.getElementById('formNouveauProduit').style.display = 'none';
});
document.getElementById('npType').addEventListener('change', (e) => {
  document.getElementById('champsLivre').style.display = e.target.value === 'livre' ? 'block' : 'none';
  document.getElementById('champsCahier').style.display = e.target.value === 'cahier' ? 'block' : 'none';
});
document.getElementById('btnCreerProduit').addEventListener('click', async () => {
  const body = {
    nom: document.getElementById('npNom').value.trim(),
    categorie_id: document.getElementById('npCategorie').value || null,
    fournisseur_id: document.getElementById('npFournisseur').value || null,
    prix_achat: Number(document.getElementById('npPrixAchat').value) || 0,
    prix_vente: Number(document.getElementById('npPrixVente').value) || 0,
    stock: Number(document.getElementById('npStock').value) || 0,
    seuil_alerte: Number(document.getElementById('npSeuil').value) || 5,
    code_barre: document.getElementById('npCodeBarre').value.trim() || null,
    type_produit: document.getElementById('npType').value,
    isbn: document.getElementById('npIsbn').value.trim() || null,
    auteur: document.getElementById('npAuteur').value.trim() || null,
    editeur: document.getElementById('npEditeur').value.trim() || null,
    classe: document.getElementById('npClasse').value.trim() || null,
    matiere: document.getElementById('npMatiere').value.trim() || null,
    annee_scolaire: document.getElementById('npAnneeScolaire').value.trim() || null,
    niveau: document.getElementById('npNiveau').value.trim() || null,
    marque: document.getElementById('npMarque').value.trim() || null,
    pagination: Number(document.getElementById('npPagination').value) || null,
    format: document.getElementById('npFormat').value.trim() || null,
    couleur: document.getElementById('npCouleur').value.trim() || null,
  };
  if (!body.nom){ alert('Le nom du produit est requis.'); return; }
  await fetch('/api/produits', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  document.getElementById('formNouveauProduit').style.display = 'none';
  document.getElementById('npNom').value = '';
  document.getElementById('npPrixAchat').value = '';
  document.getElementById('npPrixVente').value = '';
  document.getElementById('npStock').value = 0;
  document.getElementById('npCodeBarre').value = '';
  document.getElementById('npIsbn').value = '';
  document.getElementById('npAuteur').value = '';
  document.getElementById('npEditeur').value = '';
  document.getElementById('npClasse').value = '';
  document.getElementById('npMatiere').value = '';
  document.getElementById('npAnneeScolaire').value = '';
  document.getElementById('npNiveau').value = '';
  document.getElementById('npMarque').value = '';
  document.getElementById('npPagination').value = '';
  document.getElementById('npFormat').value = '';
  document.getElementById('npCouleur').value = '';
  await chargerReferentiels();
  await chargerStock();
});

/* ---------------- ACHATS ---------------- */
async function chargerAchats(){
  const liste = await fetch('/api/achats').then(r=>r.json());
  document.getElementById('tableAchats').innerHTML = liste.map(a => `
    <tr>
      <td>${new Date(a.date).toLocaleDateString('fr-FR')}</td>
      <td>${a.produit_nom}</td>
      <td>${a.quantite}</td>
      <td>${fmt(a.prix_achat_unitaire)}</td>
      <td>${a.dette > 0 ? fmt(a.dette) : '—'}</td>
    </tr>
  `).join('');
}

document.getElementById('btnEnregistrerAchat').addEventListener('click', async () => {
  const body = {
    produit_id: Number(document.getElementById('achatProduit').value),
    fournisseur_id: document.getElementById('achatFournisseur').value || null,
    quantite: Number(document.getElementById('achatQuantite').value),
    prix_achat_unitaire: Number(document.getElementById('achatPrix').value),
  };
  const msg = document.getElementById('achatMessage');
  if (!body.produit_id || !body.quantite || !body.prix_achat_unitaire){
    msg.textContent = 'Merci de renseigner produit, quantité et prix d\'achat.';
    msg.className = 'message erreur';
    return;
  }
  await fetch('/api/achats', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  msg.textContent = 'Entrée de stock enregistrée.';
  msg.className = 'message succes';
  document.getElementById('achatQuantite').value = 1;
  document.getElementById('achatPrix').value = '';
  await chargerReferentiels();
  await chargerAchats();
});

/* ---------------- FACTURES ---------------- */
async function chargerFactures(){
  const liste = await fetch('/api/factures').then(r=>r.json());
  document.getElementById('tableFactures').innerHTML = liste.map(f => `
    <tr>
      <td>${f.numero}</td>
      <td>${new Date(f.date).toLocaleDateString('fr-FR')}</td>
      <td>${f.client_nom || 'Client de passage'}</td>
      <td>${fmt(f.total)}</td>
      <td>${f.statut}</td>
      <td><button class="btn-lien" data-voir="${f.id}">Voir</button></td>
    </tr>
  `).join('');

  document.querySelectorAll('[data-voir]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const facture = await fetch(`/api/factures/${btn.dataset.voir}`).then(r=>r.json());
      afficherRecu(facture);
    });
  });
}

/* ---------------- RAPPORTS ---------------- */
async function chargerRapports(){
  const jour = await fetch('/api/rapports/jour').then(r=>r.json());
  document.getElementById('rapRecette').textContent = fmt(jour.recette);
  document.getElementById('rapBenefice').textContent = fmt(jour.benefice);
  document.getElementById('rapNbFactures').textContent = jour.nb_factures;

  const top = await fetch('/api/rapports/top-produits').then(r=>r.json());
  document.getElementById('tableTop').innerHTML = top.map(t => `
    <tr><td>${t.nom}</td><td>${t.quantite_vendue}</td><td>${fmt(t.ca)}</td></tr>
  `).join('') || '<tr><td colspan="3" class="muted">Aucune vente pour le moment.</td></tr>';

  const faible = await fetch('/api/rapports/stock-faible').then(r=>r.json());
  document.getElementById('tableStockFaible').innerHTML = faible.map(p => `
    <tr><td>${p.nom}</td><td>${p.stock}</td><td>${p.seuil_alerte}</td></tr>
  `).join('') || '<tr><td colspan="3" class="muted">Aucun produit en stock faible.</td></tr>';
}

/* ---------------- PWA : enregistrement du service worker ---------------- */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch(() => {});
  });
}

/* ================================================================
   AUTHENTIFICATION, PERMISSIONS, TABLEAU DE BORD, UTILISATEURS
   ================================================================ */

let utilisateurCourant = null;

const PERMISSIONS = {
  vente:        ['admin', 'caissier'],
  stock:        ['admin', 'gestionnaire_stock'],
  achats:       ['admin', 'gestionnaire_stock'],
  factures:     ['admin', 'caissier'],
  clients:      ['admin', 'caissier'],
  fournisseurs: ['admin', 'gestionnaire_stock'],
  depenses:     ['admin', 'gestionnaire_stock'],
  rapports:     ['admin', 'caissier', 'gestionnaire_stock'],
  dashboard:    ['admin', 'caissier', 'gestionnaire_stock'],
  utilisateurs: ['admin'],
  parametres:   ['admin'],
  comptabilite: ['admin'],
};

function appliquerPermissions(){
  document.querySelectorAll('.tab').forEach(btn => {
    const tab = btn.dataset.tab;
    const autorise = !PERMISSIONS[tab] || PERMISSIONS[tab].includes(utilisateurCourant.role);
    btn.style.display = autorise ? '' : 'none';
  });
  // Bascule sur le premier onglet autorise si l'onglet actif est masque
  const actif = document.querySelector('.tab.active');
  if (actif && actif.style.display === 'none'){
    const premierVisible = [...document.querySelectorAll('.tab')].find(b => b.style.display !== 'none');
    if (premierVisible) premierVisible.click();
  }
}

async function verifierSession(){
  try {
    const res = await fetch('/api/me');
    if (!res.ok) throw new Error();
    utilisateurCourant = await res.json();
    demarrerApresConnexion();
  } catch {
    document.getElementById('ecranLogin').style.display = 'flex';
  }
}

function demarrerApresConnexion(){
  document.getElementById('ecranLogin').style.display = 'none';
  document.getElementById('nomUtilisateurTopbar').textContent = utilisateurCourant.nom;
  document.getElementById('roleUtilisateurTopbar').textContent = libelleRole(utilisateurCourant.role);
  appliquerPermissions();
  chargerReferentiels();
  if (document.querySelector('.tab.active')?.dataset.tab === 'dashboard') chargerDashboard();
  majIndicateurConnexion();
  if (navigator.onLine) synchroniserVentesEnAttente();
  reinitialiserMinuteurInactivite();
}

function libelleRole(role){
  return { admin: 'Administrateur', gestionnaire_stock: 'Gestionnaire de stock', caissier: 'Caissier' }[role] || role;
}

document.getElementById('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const identifiant = document.getElementById('loginIdentifiant').value.trim();
  const mot_de_passe = document.getElementById('loginMotDePasse').value;
  const msg = document.getElementById('loginMessage');
  const res = await fetch('/api/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifiant, mot_de_passe })
  });
  const data = await res.json();
  if (!res.ok){
    msg.textContent = data.error || 'Erreur de connexion';
    return;
  }
  utilisateurCourant = data.utilisateur;
  document.getElementById('loginMotDePasse').value = '';
  msg.textContent = '';
  demarrerApresConnexion();
});

document.getElementById('btnDeconnexion').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST' });
  utilisateurCourant = null;
  location.reload();
});

/* ---------- Changer son propre mot de passe ---------- */
document.getElementById('btnOuvrirChangerMdp').addEventListener('click', () => {
  document.getElementById('modaleChangerMdp').style.display = 'flex';
});
document.getElementById('btnFermerChangerMdp').addEventListener('click', () => {
  document.getElementById('modaleChangerMdp').style.display = 'none';
});
document.getElementById('formChangerMdp').addEventListener('submit', async (e) => {
  e.preventDefault();
  const ancien_mot_de_passe = document.getElementById('mdpActuel').value;
  const nouveau_mot_de_passe = document.getElementById('mdpNouveau').value;
  const msg = document.getElementById('changerMdpMessage');
  const res = await fetch('/api/changer-mot-de-passe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ancien_mot_de_passe, nouveau_mot_de_passe })
  });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Mot de passe modifie.';
  msg.className = 'message succes';
  document.getElementById('formChangerMdp').reset();
});

/* ---------- Mot de passe oublie ---------- */
document.getElementById('lienMdpOublie').addEventListener('click', (e) => {
  e.preventDefault();
  document.getElementById('modaleMdpOublie').style.display = 'flex';
});
document.getElementById('btnFermerMdpOublie').addEventListener('click', () => {
  document.getElementById('modaleMdpOublie').style.display = 'none';
  document.getElementById('etapeQuestion').style.display = 'none';
  document.getElementById('mdpOublieMessage').textContent = '';
});
document.getElementById('btnDemanderQuestion').addEventListener('click', async () => {
  const identifiant = document.getElementById('mdpOublieIdentifiant').value.trim();
  const msg = document.getElementById('mdpOublieMessage');
  const res = await fetch('/api/mot-de-passe-oublie/question', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ identifiant })
  });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; return; }
  msg.textContent = '';
  document.getElementById('questionAffichee').textContent = data.question;
  document.getElementById('etapeQuestion').style.display = 'block';
});
document.getElementById('btnReinitialiserMdp').addEventListener('click', async () => {
  const identifiant = document.getElementById('mdpOublieIdentifiant').value.trim();
  const reponse_secrete = document.getElementById('reponseSecrete').value;
  const nouveau_mot_de_passe = document.getElementById('mdpOublieNouveau').value;
  const msg = document.getElementById('mdpOublieMessage');
  const res = await fetch('/api/mot-de-passe-oublie/reinitialiser', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifiant, reponse_secrete, nouveau_mot_de_passe })
  });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; return; }
  msg.textContent = 'Mot de passe reinitialise. Vous pouvez vous connecter.';
});

/* ---------- DASHBOARD ---------- */
async function chargerDashboard(){
  const d = await fetch('/api/dashboard').then(r=>r.json());
  document.getElementById('dashCaJour').textContent = fmt(d.ca_jour);
  document.getElementById('dashCaSemaine').textContent = fmt(d.ca_semaine);
  document.getElementById('dashCaMois').textContent = fmt(d.ca_mois);
  document.getElementById('dashBeneficeJour').textContent = fmt(d.benefice_jour);
  document.getElementById('dashBeneficeMois').textContent = fmt(d.benefice_mois);
  document.getElementById('dashDepensesMois').textContent = fmt(d.depenses_mois);
  document.getElementById('dashBeneficeReelMois').textContent = fmt(d.benefice_reel_mois);
  document.getElementById('dashNbFactures').textContent = d.nb_factures_mois;
  document.getElementById('dashNbClients').textContent = d.nb_clients;

  document.getElementById('dashTopProduits').innerHTML = d.top_produits.map(t => `
    <tr><td>${t.nom}</td><td>${t.quantite_vendue}</td><td>${fmt(t.ca)}</td></tr>
  `).join('') || '<tr><td colspan="3" class="muted">Aucune vente.</td></tr>';

  document.getElementById('dashStockFaible').innerHTML = d.stock_faible.map(p => `
    <tr><td>${p.nom}</td><td>${p.stock}</td><td>${p.seuil_alerte}</td></tr>
  `).join('') || '<tr><td colspan="3" class="muted">Aucune alerte de stock.</td></tr>';

  dessinerGraphiqueEvolution(d.evolution_7j);
}

function dessinerGraphiqueEvolution(donnees){
  const zone = document.getElementById('graphiqueEvolution');
  const max = Math.max(...donnees.map(d => d.ca), 1);
  const jours = ['Dim','Lun','Mar','Mer','Jeu','Ven','Sam'];
  zone.innerHTML = donnees.map(d => {
    const hauteur = Math.round((d.ca / max) * 100);
    const dateObj = new Date(d.jour + 'T00:00:00');
    return `
      <div class="barre-jour">
        <div class="barre-valeur" title="${fmt(d.ca)}">
          <div class="barre-remplissage" style="height:${hauteur}%"></div>
        </div>
        <div class="barre-label">${jours[dateObj.getDay()]}</div>
      </div>
    `;
  }).join('');
}

/* ---------- UTILISATEURS (admin uniquement) ---------- */
async function chargerUtilisateurs(){
  const liste = await fetch('/api/utilisateurs').then(r=>r.json());
  document.getElementById('tableUtilisateurs').innerHTML = liste.map(u => `
    <tr>
      <td>${u.nom}</td>
      <td>${u.identifiant}</td>
      <td>${libelleRole(u.role)}</td>
      <td>${u.actif ? 'Actif' : 'Desactive'}</td>
      <td>
        <button class="btn-lien" data-toggle-actif="${u.id}" data-actif="${u.actif}">${u.actif ? 'Desactiver' : 'Activer'}</button>
        <button class="btn-lien" data-reset-mdp="${u.id}">Reinitialiser mdp</button>
      </td>
    </tr>
  `).join('');

  document.querySelectorAll('[data-toggle-actif]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.toggleActif;
      const actifActuel = btn.dataset.actif === '1';
      const u = liste.find(x => String(x.id) === id);
      await fetch(`/api/utilisateurs/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nom: u.nom, role: u.role, actif: !actifActuel })
      });
      chargerUtilisateurs();
    });
  });
  document.querySelectorAll('[data-reset-mdp]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const nouveau = prompt('Nouveau mot de passe pour cet utilisateur :');
      if (!nouveau) return;
      const res = await fetch(`/api/utilisateurs/${btn.dataset.resetMdp}/reinitialiser-mot-de-passe`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nouveau_mot_de_passe: nouveau })
      });
      const data = await res.json();
      alert(res.ok ? 'Mot de passe reinitialise.' : data.error);
    });
  });
}

document.getElementById('formNouvelUtilisateur').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('nouvelUtilisateurMessage');
  const body = {
    nom: document.getElementById('nuNom').value.trim(),
    identifiant: document.getElementById('nuIdentifiant').value.trim(),
    mot_de_passe: document.getElementById('nuMotDePasse').value,
    role: document.getElementById('nuRole').value,
    question_secrete: document.getElementById('nuQuestionSecrete').value.trim() || null,
    reponse_secrete: document.getElementById('nuReponseSecrete').value.trim() || null,
  };
  const res = await fetch('/api/utilisateurs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Utilisateur cree.';
  msg.className = 'message succes';
  document.getElementById('formNouvelUtilisateur').reset();
  chargerUtilisateurs();
});

/* ---------- CLIENTS ---------- */
async function chargerClients(){
  const liste = await fetch('/api/clients').then(r=>r.json());
  document.getElementById('tableClients').innerHTML = liste.map(c => `
    <tr>
      <td>${c.nom}</td>
      <td>${c.telephone || '—'}</td>
      <td>${fmt(c.cumul_achats)}</td>
      <td>${c.dette > 0 ? fmt(c.dette) : '—'}</td>
      <td>${c.fidele ? `⭐ ${c.recompense_fidelite}` : '—'}</td>
    </tr>
  `).join('') || '<tr><td colspan="5" class="muted">Aucun client.</td></tr>';
}
document.getElementById('formNouveauClient').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('nouveauClientMessage');
  const body = {
    nom: document.getElementById('ncNom').value.trim(),
    telephone: document.getElementById('ncTelephone').value.trim() || null,
    email: document.getElementById('ncEmail').value.trim() || null,
    adresse: document.getElementById('ncAdresse').value.trim() || null,
  };
  const res = await fetch('/api/clients', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Client ajouté.';
  msg.className = 'message succes';
  document.getElementById('formNouveauClient').reset();
  await chargerReferentiels();
  chargerClients();
});

/* ---------- FOURNISSEURS ---------- */
async function chargerFournisseurs(){
  const liste = await fetch('/api/fournisseurs').then(r=>r.json());
  document.getElementById('tableFournisseurs').innerHTML = liste.map(f => `
    <tr>
      <td>${f.nom}</td>
      <td>${f.telephone || '—'}</td>
      <td>${f.ville || '—'}</td>
      <td>${f.dette > 0 ? fmt(f.dette) : '—'}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" class="muted">Aucun fournisseur.</td></tr>';
}
document.getElementById('formNouveauFournisseur').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('nouveauFournisseurMessage');
  const body = {
    nom: document.getElementById('nfNom').value.trim(),
    contact: document.getElementById('nfContact').value.trim() || null,
    telephone: document.getElementById('nfTelephone').value.trim() || null,
    whatsapp: document.getElementById('nfWhatsapp').value.trim() || null,
    ville: document.getElementById('nfVille').value.trim() || null,
    adresse: document.getElementById('nfAdresse').value.trim() || null,
  };
  const res = await fetch('/api/fournisseurs', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Fournisseur ajouté.';
  msg.className = 'message succes';
  document.getElementById('formNouveauFournisseur').reset();
  await chargerReferentiels();
  chargerFournisseurs();
});

/* ---------- DEPENSES ---------- */
async function chargerDepenses(){
  const liste = await fetch('/api/depenses').then(r=>r.json());
  document.getElementById('tableDepenses').innerHTML = liste.map(d => `
    <tr>
      <td>${new Date(d.date).toLocaleDateString('fr-FR')}</td>
      <td>${d.categorie}</td>
      <td>${d.description || '—'}</td>
      <td>${fmt(d.montant)}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" class="muted">Aucune dépense enregistrée.</td></tr>';
}
document.getElementById('formNouvelleDepense').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('nouvelleDepenseMessage');
  const body = {
    categorie: document.getElementById('depCategorie').value,
    description: document.getElementById('depDescription').value.trim() || null,
    montant: Number(document.getElementById('depMontant').value),
  };
  if (!body.montant){ msg.textContent = 'Le montant est requis.'; msg.className = 'message erreur'; return; }
  const res = await fetch('/api/depenses', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Dépense enregistrée.';
  msg.className = 'message succes';
  document.getElementById('formNouvelleDepense').reset();
  chargerDepenses();
});

/* ---------- PARAMETRES BOUTIQUE ---------- */
async function chargerParametres(){
  const p = await fetch('/api/parametres').then(r=>r.json());
  document.getElementById('paramNom').value = p.nom_boutique || '';
  document.getElementById('paramAdresse').value = p.adresse || '';
  document.getElementById('paramTelephone').value = p.telephone || '';
  document.getElementById('paramWhatsapp').value = p.whatsapp || '';
  document.getElementById('paramEmail').value = p.email || '';
  document.getElementById('paramNumeroFiscal').value = p.numero_fiscal || '';
  document.getElementById('paramLogo').value = p.logo || '';
  document.getElementById('paramSeuilFidelite').value = p.seuil_fidelite || 100000;
  document.getElementById('paramRecompenseFidelite').value = p.recompense_fidelite || '';
}
document.getElementById('formParametres').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('parametresMessage');
  const body = {
    nom_boutique: document.getElementById('paramNom').value.trim(),
    adresse: document.getElementById('paramAdresse').value.trim() || null,
    telephone: document.getElementById('paramTelephone').value.trim() || null,
    whatsapp: document.getElementById('paramWhatsapp').value.trim() || null,
    email: document.getElementById('paramEmail').value.trim() || null,
    numero_fiscal: document.getElementById('paramNumeroFiscal').value.trim() || null,
    logo: document.getElementById('paramLogo').value.trim() || null,
    seuil_fidelite: Number(document.getElementById('paramSeuilFidelite').value) || 100000,
    recompense_fidelite: document.getElementById('paramRecompenseFidelite').value.trim() || null,
  };
  const res = await fetch('/api/parametres', { method:'PUT', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok){ msg.textContent = data.error; msg.className = 'message erreur'; return; }
  msg.textContent = 'Paramètres enregistrés.';
  msg.className = 'message succes';
  await chargerReferentiels(); // pour que le prochain reçu utilise les nouvelles infos
  chargerSauvegardes();
});

/* ---------- COMPTABILITE ---------- */
function datesParDefautCompta(){
  if (!document.getElementById('comptaDebut').value){
    const aujourdhui = new Date().toISOString().slice(0, 10);
    const debutMois = aujourdhui.slice(0, 7) + '-01';
    document.getElementById('comptaDebut').value = debutMois;
    document.getElementById('comptaFin').value = aujourdhui;
  }
}
async function chargerComptabilite(){
  datesParDefautCompta();
  const debut = document.getElementById('comptaDebut').value;
  const fin = document.getElementById('comptaFin').value;

  const resultat = await fetch(`/api/comptabilite/resultat?debut=${debut}&fin=${fin}`).then(r=>r.json());
  document.getElementById('cptRecettes').textContent = fmt(resultat.recettes);
  document.getElementById('cptAchats').textContent = fmt(resultat.achats_payes);
  document.getElementById('cptDepenses').textContent = fmt(resultat.depenses);
  document.getElementById('cptResultat').textContent = fmt(resultat.resultat);

  const balance = await fetch('/api/comptabilite/balance').then(r=>r.json());
  document.getElementById('cptSoldeCaisse').textContent = fmt(balance.solde_caisse);
  document.getElementById('cptDetteClients').textContent = fmt(balance.dette_clients);
  document.getElementById('cptDetteFournisseurs').textContent = fmt(balance.dette_fournisseurs);

  const journal = await fetch(`/api/comptabilite/journal?debut=${debut}&fin=${fin}`).then(r=>r.json());
  document.getElementById('tableJournal').innerHTML = journal.map(j => `
    <tr>
      <td>${new Date(j.date).toLocaleString('fr-FR')}</td>
      <td>${j.type}</td>
      <td>${j.libelle}</td>
      <td>${j.sens === 'entree' ? '⬆️ Entrée' : '⬇️ Sortie'}</td>
      <td>${fmt(j.montant)}</td>
    </tr>
  `).join('') || '<tr><td colspan="5" class="muted">Aucun mouvement sur cette période.</td></tr>';
}
document.getElementById('btnActualiserCompta').addEventListener('click', chargerComptabilite);

/* ---------- SAUVEGARDES ---------- */
async function chargerSauvegardes(){
  const liste = await fetch('/api/sauvegardes').then(r=>r.json());
  document.getElementById('tableSauvegardes').innerHTML = liste.map(s => `
    <tr>
      <td>${s.nom}</td>
      <td>${new Date(s.date).toLocaleString('fr-FR')}</td>
      <td>${(s.taille / 1024).toFixed(0)} Ko</td>
      <td>
        <a class="btn-lien" href="/api/sauvegardes/${encodeURIComponent(s.nom)}/telecharger">⬇️ Télécharger</a>
        <button class="btn-lien" data-restaurer="${s.nom}">♻️ Restaurer</button>
      </td>
    </tr>
  `).join('') || '<tr><td colspan="4" class="muted">Aucune sauvegarde pour le moment.</td></tr>';

  document.querySelectorAll('[data-restaurer]').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Restaurer "${btn.dataset.restaurer}" ? Toutes les données saisies après cette sauvegarde seront perdues. L'application va redémarrer.`)) return;
      const res = await fetch(`/api/sauvegardes/${encodeURIComponent(btn.dataset.restaurer)}/restaurer`, { method: 'POST' });
      const data = await res.json();
      alert(res.ok ? data.message : data.error);
      if (res.ok) setTimeout(() => location.reload(), 3000);
    });
  });
}
document.getElementById('btnCreerSauvegarde').addEventListener('click', async () => {
  await fetch('/api/sauvegardes/creer', { method: 'POST' });
  chargerSauvegardes();
});

verifierSession();
