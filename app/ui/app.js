"use strict";
const $ = id => document.getElementById(id);
const hote = window.chrome.webview;

/* ---------- Données enregistrées ---------- */
const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle)) ?? defaut; } catch { return defaut; } };
const ecrire = (cle, v) => localStorage.setItem(cle, JSON.stringify(v));
let favoris = lire("favoris", FAVORIS_DEPART);
let comptes = lire("comptes", {});   // id -> "connecte" | "invite"
let perso = lire("perso", []);       // sites ajoutés par l'utilisateur
let pub = lire("pub", true);         // bloquer les publicités
let refus = lire("refus", true);     // refuser les cookies des plateformes
let possede = lire("possede", Object.keys(comptes).filter(id => comptes[id] === "connecte")); // plateformes où l'utilisateur a un compte
let filtre = lire("filtre", "favoris"); // "comptes" | "favoris" | "toutes"
if (filtre === "miennes") filtre = "favoris"; // ancien nom

let ordre = lire("ordre", []);       // identifiants dans l'ordre choisi, vide = ordre d'origine
const rang = id => { const i = ordre.indexOf(id); return i < 0 ? ordre.length : i; }; // nouvelles plateformes à la fin
const plateformes = () => PLATEFORMES.concat(perso).sort((a, b) => rang(a.id) - rang(b.id));
const trouver = id => plateformes().find(p => p.id === id);
const parJw = {};
for (const p of PLATEFORMES) for (const t of p.jw) parJw[t] = p;
const miennes = () => plateformes().filter(p => favoris.includes(p.id) || possede.includes(p.id));

/* ---------- Petites aides ---------- */
function el(tag, props, ...enfants) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...enfants.filter(x => x != null));
  return e;
}
function toast(texte) {
  $("toast").textContent = texte;
  $("toast").classList.add("vu");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $("toast").classList.remove("vu"), 3500);
}
function logo(p, clic) {
  const b = el("button", { className: "logo " + (p.css || ""), textContent: p.logo, onclick: clic });
  b.setAttribute("aria-label", p.name);
  b.style.background = p.bg;
  b.style.color = p.fg;
  return b;
}
const image = (chemin, profil) =>
  "https://images.justwatch.com" + chemin.replace("{profile}", profil).replace("{format}", "webp");

/* ---------- Dialogue avec la fenêtre ---------- */
const attente = new Map();
let compteur = 0;
function requete(query, variables) {
  return new Promise(ok => {
    const id = String(++compteur);
    attente.set(id, ok);
    hote.postMessage({ cmd: "query", id, body: JSON.stringify({ query, variables }) });
  });
}
hote.addEventListener("message", ({ data: m }) => {
  if (m.type === "result") {
    attente.get(m.id)?.(m.data);
    attente.delete(m.id);
  } else if (m.type === "version") {
    $("version").textContent = "Ma Télé " + m.version;
  } else if (m.type === "update") {
    $("maj").hidden = false;
    $("version").textContent += " · version " + m.version + " prête, installée à la fermeture";
    toast("Mise à jour " + m.version + " prête : elle s'installera à la fermeture");
  } else if (m.type === "notes") {
    file = file.then(() => noterTout(m.notes)).catch(() => {});
  } else if (m.type === "connected") {
    comptes[m.id] = "connecte";
    ecrire("comptes", comptes);
    if (!possede.includes(m.id)) { possede.push(m.id); ecrire("possede", possede); }
    dessinerApplis();
    toast("Connecté à " + (trouver(m.id)?.name || "la plateforme"));
  }
});

/* ---------- Ouvrir une plateforme ---------- */
const SANS_REPRISE = ["youtube", "twitch"]; // vidéos et directs, pas des séries
function lancer(p, cible, connexion) {
  if ($("fiche").open) $("fiche").close();
  hote.postMessage({ cmd: "open", id: p.id, name: p.name, url: p.url, target: cible || null, refuse: refus, block: pub, track: !!trouver(p.id) && !SANS_REPRISE.includes(p.id), login: connexion ? (p.login || {}) : null });
}
function ouvrir(p, cible) {
  if (comptes[p.id]) return lancer(p, cible, false);
  if (!p.gratuit) return lancer(p, cible, true);
  // Plateforme gratuite : le compte est facultatif.
  afficherFiche(el("div", {},
    el("h1", { textContent: p.name }),
    el("p", { className: "desc", textContent: "Tu peux te connecter à ton compte ou regarder sans compte." }),
    el("div", { className: "choix" },
      el("button", { className: "bouton", textContent: "Se connecter", onclick: () => lancer(p, cible, true) }),
      el("button", { className: "bouton fermer", textContent: "Continuer sans compte", onclick: () => {
        comptes[p.id] = "invite"; ecrire("comptes", comptes); dessinerApplis(); lancer(p, cible, false);
      } }))));
}

/* ---------- Films et séries ---------- */
const REQUETE = `query T($filter:TitleFilter,$first:Int!,$offset:Int){popularTitles(country:FR,first:$first,offset:$offset,filter:$filter){edges{node{
 id objectType content(country:FR,language:"fr"){title originalTitle originalReleaseYear originalReleaseDate runtime posterUrl shortDescription backdrops{backdropUrl}}
 offers(country:FR,platform:WEB){monetizationType standardWebURL package{clearName technicalName}}}}}}`;

async function chercherTitres(filter, first, offset = 0) {
  const r = await requete(REQUETE, { filter, first, offset });
  if (!r?.data?.popularTitles) return null;
  return r.data.popularTitles.edges.map(({ node: n }) => {
    const offres = new Map(), seances = new Map(), autres = new Set();
    for (const o of n.offers || []) {
      if (o.monetizationType === "CINEMA") {
        const salle = CINEMAS[o.package.technicalName];
        if (salle && !seances.has(salle)) seances.set(salle, o.standardWebURL);
        continue;
      }
      const p = parJw[o.package.technicalName];
      const inclus = ["FLATRATE", "FREE", "ADS"].includes(o.monetizationType);
      if (p && inclus) { if (!offres.has(p.id)) offres.set(p.id, o.standardWebURL); }
      else autres.add(o.package.clearName.trim() + (inclus ? "" : " (location/achat)"));
    }
    const c = n.content;
    return { id: n.id, titre: c.title, original: c.originalTitle || "", annee: c.originalReleaseYear, date: c.originalReleaseDate || "", duree: c.runtime, seances, type: n.objectType === "SHOW" ? "Série" : "Film",
      desc: c.shortDescription || "", affiche: c.posterUrl, fond: c.backdrops?.[0]?.backdropUrl, offres, autres: [...autres] };
  });
}
/* Mes plateformes d'abord ; « liste » limite aux plateformes choisies */
function plateformesDe(t, liste) {
  const m = miennes().map(p => p.id);
  return [...t.offres.keys()].map(trouver).filter(p => !liste || liste.includes(p)).sort((a, b) => m.includes(b.id) - m.includes(a.id));
}
const codes = (liste = miennes()) => liste.flatMap(p => p.court || []);

function afficherFiche(...contenu) {
  const d = $("fiche");
  d.replaceChildren(...contenu);
  if (!d.open) d.showModal();
  d.querySelector("button").focus();
}
function fiche(t, liste) {
  const ps = plateformesDe(t, liste), salles = [...t.seances];
  const autres = plateformesDe(t).filter(p => !ps.includes(p)).map(p => p.name).concat(t.autres);
  const img = t.affiche ? el("img", { src: image(t.affiche, "s332"), alt: "" }) : null;
  afficherFiche(el("div", { className: "fiche" }, img, el("div", {},
    el("h1", { textContent: t.titre }),
    el("p", { className: "doux", textContent: [t.type, t.annee].filter(Boolean).join(" · ") }),
    el("p", { className: "desc", textContent: t.desc }),
    salles.length ? el("p", { textContent: "Au cinéma : séances et réservation" }) : null,
    salles.length ? el("div", { className: "choix" }, ...salles.map(([s, url]) => logo(s, () => lancer({ ...s, url }, null, false)))) : null,
    ps.length || !salles.length ? el("p", { textContent: ps.length ? "Regarder sur" : "Pas disponible sur les plateformes de l'application." }) : null,
    ps.length ? el("div", { className: "choix" }, ...ps.map(p => logo(p, () => ouvrir(p, t.offres.get(p.id))))) : null,
    autres.length ? el("p", { className: "doux", textContent: "Aussi : " + autres.slice(0, 6).join(", ") }) : null,
    el("button", { className: "bouton fermer", textContent: "Fermer", onclick: () => $("fiche").close() }))));
}
$("fiche").addEventListener("click", e => { if (e.target === $("fiche")) $("fiche").close(); });

/* ---------- Accueil ---------- */
let une = [], posHero = 0, codesAffiches = null;
function carte(t) {
  return el("button", { className: "carte", onclick: () => fiche(t) },
    el("img", { src: image(t.fond, "s640"), alt: "", loading: "lazy" }),
    el("span", { textContent: t.titre }));
}
function hero(i) {
  const t = une[i];
  if (!t) return;
  posHero = i;
  const img = $("hero-img");
  img.classList.remove("pret");
  img.onload = () => img.classList.add("pret");
  img.src = image(t.fond, "s1440");
  $("hero-titre").textContent = t.titre;
  $("hero-desc").textContent = t.desc;
  $("hero-ou").textContent = plateformesDe(t).slice(0, 3).map(p => p.name).join(" · ");
  $("hero-voir").hidden = false;
  $("hero-voir").onclick = () => fiche(t);
}
async function chargerAccueil() {
  const c = codes(), cle = c.join();
  if (cle === codesAffiches) return;
  codesAffiches = cle;
  const f = type => ({ objectTypes: [type], ...(c.length ? { packages: c } : {}) });
  const [series, films] = await Promise.all([chercherTitres(f("SHOW"), 20), chercherTitres(f("MOVIE"), 20)]);
  if (cle !== codesAffiches) return;
  if (!series || !films) {
    codesAffiches = null; // on réessaiera au prochain passage sur l'accueil
    if (!une.length) $("hero-desc").textContent = "Les suggestions ne sont pas disponibles pour le moment. Tes applications fonctionnent quand même.";
    return;
  }
  const ok = l => l.filter(t => t.fond && t.offres.size);
  const s = ok(series), m = ok(films);
  une = [];
  for (let i = 0; i < 4; i++) une.push(...[s[i], m[i]].filter(Boolean));
  $("series").replaceChildren(...s.slice(4).map(carte));
  $("films").replaceChildren(...m.slice(4).map(carte));
  $("t-series").hidden = s.length < 5;
  $("t-films").hidden = m.length < 5;
  hero(0);
}
setInterval(() => {
  if (!document.hidden && !$("accueil").hidden && !$("fiche").open && une.length) hero((posHero + 1) % une.length);
}, 10000);

/* ---------- Reprendre ---------- */
let reprises = lire("reprises", []); // { cle, id, url, titre, fond, offre, serie, episode, pos, dur, fini, quand }
let retires = lire("retires", []).map(x => Array.isArray(x) ? x : [x]); // séries retirées : une liste de repères pour chacune
let file = Promise.resolve();        // les relevés sont traités un par un
const simple = x => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

const colle = x => simple(x).replace(/ /g, ""); // « DAN DA DAN » = « Dandadan »
/* Une série retirée est reconnue par sa clé, son titre ou l'adresse de l'épisode : son nom peut être corrigé plus tard. */
const reperes = (p, cle, titre, url) => [cle, titre === "Vidéo en cours" ? cle : p.id + "|" + colle(titre),p.id + "@" + (/[?&](v|id)=/.test(url) ? url : url.split(/[?#]/)[0])];
const estRetire = liste => retires.some(r => r.some(x => liste.includes(x)));

/* Reconnaît la série ou le film parmi les textes relevés sur la page */
async function reconnaitre(p, textes) {
  const nets = textes.map(x => x.replace(/^(regarder|watch|lecture|lire|play|reprendre)\s+/i, "").replace(/\s+-?\s*(regardez )?(sur|on)\s+\S+$/i, "").trim())
    .filter(x => x.length > 1 && x.length < 120 && simple(x) && simple(x) !== simple(p.name)
      && !/^(s?\d+\W*(e\d+)?|\d+\s*(min|m|h|%).*|.*\b(vf|vostfr|doublage|sous-titres|restante?s?|nouveau|new|dub|sub)\b.*)$/i.test(x));
  // « S5 E25 - Titre » est un nom d'épisode, pas de série : il ne sert qu'en dernier recours.
  const EPISODE = /^(s(aison )?\d+\W*)?([ée]pisode|[ée]p|[ée])\.?\s*\d+\s*[-–—:]?\s*/i;
  const propres = nets.filter(x => !EPISODE.test(x)), episodes = nets.filter(x => EPISODE.test(x)).map(x => x.replace(EPISODE, "")).filter(Boolean);
  const debut = x => x.split(/\s[-–—|·]\s|\s?: |, |\s\(|\s(?=(?:saison|season|[ée]pisode|s\d+|é\d+)(?![a-z]))/i)[0].trim();
  const essais = [...new Set(propres.flatMap(x => [x, debut(x)]))].filter(Boolean).slice(0, 12);
  for (const q of essais) {
    const r = await chercherTitres({ searchQuery: q, ...(p.court ? { packages: p.court } : {}) }, 5);
    if (!r) return null; // hors ligne : on réessaiera
    const s = colle(q);
    const t = r.filter(t => (!p.court || t.offres.has(p.id)) && (s === colle(t.titre) || s === colle(t.original)))[0];
    if (t) return { cle: p.id + ":" + t.id, titre: t.titre, fond: t.fond, offre: t.offres.get(p.id), serie: t.type === "Série" };
  }
  const titre = essais.length ? debut(propres[0]) || essais[0] : episodes[0] || "Vidéo en cours";
  return { cle: p.id + ":" + (essais.length || episodes.length ? simple(titre) : ""), titre };
}
function numeroEpisode(textes) {
  const x = textes.join(" | ");
  const m = x.match(/(?:saison|season|\bs)\s*\.?\s*(\d{1,3})[^\d|]{0,14}?(?:[ée]pisode|[ée]p|[ée])\.?\s*(\d{1,4})/i);
  if (m) return "S" + +m[1] + " É" + +m[2];
  const e = x.match(/(?:^|[^\p{L}])(?:[ée]pisode|[ée]p\.?|[ée])\s*(\d{1,4})/iu) || x.match(/\((\d{1,3})\/\d{1,3}\)/); // « (3/8) » chez ARTE
  return e ? "Épisode " + +e[1] : "";
}
const memeUrl = (a, b) => a.split(/[?#]/)[0] === b.split(/[?#]/)[0] && (!/[?&](v|id)=/.test(a + b) || a === b);

async function noter(p, url, textes, vignette, lecture, quand) {
  let r = reprises.find(x => x.id === p.id && memeUrl(x.url, url));
  if (!r) {
    const t = await reconnaitre(p, textes);
    if (!t) return false;
    if (t.cle === p.id + ":") t.cle += url.split(/[?#]/)[0]; // aucun titre : l'adresse sert de repère
    if (!lecture && estRetire(reperes(p, t.cle, t.titre, url))) return true; // visite sans relancer
    r = reprises.find(x => x.cle === t.cle);
    if (r) { if (lecture || !r.dur || r.quand < quand - 6e5) Object.assign(r, { url, episode: "", pos: 0, dur: 0, fini: false }); }
    else reprises.push(r = { ...t, id: p.id, url, episode: "", pos: 0, dur: 0, fini: false, quand });
  }
  else if (!r.offre) { // pas reconnue la première fois : la page en dit peut-être plus
    const t = await reconnaitre(p, textes);
    if (!t) return false;
    if (t.cle !== p.id + ":" && (t.offre || lecture || !r.dur)) {
      reprises = reprises.filter(x => x === r || x.cle !== t.cle);
      Object.assign(r, t);
    }
  }
  if (vignette) r.vignette = vignette;
  if (!lecture) {
    const e = memeUrl(r.url, url) && numeroEpisode(textes), num = x => x.match(/\d+$/)?.[0];
    if (e && !(r.episode && num(e) === num(r.episode))) r.episode = e; // « S1 É3 » reste plutôt que « Épisode 3 »
    return true;
  }
  const episode = numeroEpisode(textes) || r.episode;
  Object.assign(r, { url, episode, pos: lecture.pos, dur: lecture.dur, quand, fini: lecture.pos / lecture.dur > .95 });
  const relance = reperes(p, r.cle, r.titre, url);
  retires = retires.filter(x => !x.some(c => relance.includes(c)));
  if (r.fini && !r.serie && !episode) { // film terminé
    reprises = reprises.filter(x => x !== r);
    retires.push(relance);
  }
  return true;
}
async function noterTout(notes) {
  let dernier = 0;
  for (const n of notes.sort((a, b) => a.quand - b.quand)) {
    const p = trouver(n.id);
    if (p) {
      if (n.elements) {
        for (const [i, e] of n.elements.entries()) if (!await noter(p, e.url, e.titres, e.image, null, n.quand - (i + 1) * 1000)) return;
      } else if (!await noter(p, n.url, n.titres, n.image, n, n.quand)) return; // hors ligne : relevés gardés
    }
    dernier = n.quand;
    reprises = reprises.sort((a, b) => b.quand - a.quand).slice(0, 40);
    ecrire("reprises", reprises);
    ecrire("retires", retires = retires.slice(-200));
    dessinerReprises();
  }
  if (dernier) hote.postMessage({ cmd: "noted", until: dernier });
}
/* Au démarrage, nouvel essai pour les titres pas encore trouvés dans le catalogue */
async function retrouver() {
  for (const r of reprises.filter(r => !r.offre)) {
    const p = trouver(r.id), t = p && await reconnaitre(p, [r.titre]);
    if (!t?.offre) continue;
    reprises = reprises.filter(x => x === r || x.cle !== t.cle);
    Object.assign(r, t);
    ecrire("reprises", reprises);
    dessinerReprises();
  }
}
function dessinerReprises() {
  const vues = reprises.filter(r => trouver(r.id));
  $("reprendre-vide").hidden = vues.length > 0;
  $("reprendre").hidden = !vues.length;
  $("reprendre").replaceChildren(...vues.map(r => {
    const p = trouver(r.id);
    const retirer = () => {
      reprises = reprises.filter(x => x !== r);
      retires.push(reperes(p, r.cle, r.titre, r.url));
      ecrire("reprises", reprises);
      ecrire("retires", retires);
      dessinerReprises();
      toast(r.titre + " retiré de « Reprendre »");
    };
    const infos = [r.fini ? "Épisode suivant" : "", p.name].filter(Boolean).join(" · ");
    const b = el("button", { className: "carte", onclick: () => ouvrir(p, r.fini && r.offre || r.url), onkeydown: e => { if (e.key === "Delete") retirer(); } },
      el("em", { textContent: p.logo }), // visible seulement sans image
      r.fond || r.vignette ? el("img", { src: r.fond ? image(r.fond, "s640") : r.vignette, alt: "", loading: "lazy", referrerPolicy: "no-referrer", onerror: e => e.target.remove() }) : null,
      el("span", {}, r.titre, el("small", { textContent: infos })),
      r.episode && !r.fini ? el("strong", { textContent: r.episode.replace("Épisode ", "É"), title: r.episode }) : null);
    b.style.background = p.bg; b.style.color = p.fg; b.querySelector("span").style.color = "#fff";
    if (r.dur && !r.fini) { const i = el("i"); i.style.width = Math.max(3, r.pos / r.dur * 100) + "%"; b.append(i); }
    const x = el("button", { className: "retirer", textContent: "×", title: "Retirer de « Reprendre »", tabIndex: -1, onclick: retirer });
    x.setAttribute("aria-label", "Retirer " + r.titre);
    return el("div", { className: "reprise" }, b, x);
  }));
}

/* Flèches de défilement sur chaque ligne de l'accueil */
for (const ligne of document.querySelectorAll("#accueil .rangee")) {
  const fleche = (sens, nom, dessin) => {
    const b = el("button", { className: "fleche " + nom, hidden: true, tabIndex: -1, onclick: () => ligne.scrollBy({
      left: sens * ligne.clientWidth * .8,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }) });
    b.setAttribute("aria-label", sens > 0 ? "Voir la suite" : "Revenir en arrière");
    b.innerHTML = '<svg viewBox="0 0 24 24"><path d="' + dessin + '"/></svg>';
    return b;
  };
  const gauche = fleche(-1, "gauche", "M15 4l-8 8 8 8"), droite = fleche(1, "droite", "M9 4l8 8-8 8");
  const cadre = el("div", { className: "defile" });
  ligne.replaceWith(cadre);
  cadre.append(ligne, gauche, droite);
  // Une flèche n'apparaît que s'il reste quelque chose à voir de son côté.
  const maj = () => {
    gauche.hidden = ligne.scrollLeft < 5;
    droite.hidden = ligne.scrollLeft + ligne.clientWidth > ligne.scrollWidth - 5;
  };
  ligne.addEventListener("scroll", maj, { passive: true });
  new ResizeObserver(maj).observe(ligne);
  new MutationObserver(maj).observe(ligne, { childList: true });
}

/* ---------- Applications et favoris ---------- */
function dessinerApplis() {
  favoris.sort((a, b) => rang(a) - rang(b)); // l'accueil suit le même ordre
  $("favoris").replaceChildren(
    ...favoris.map(trouver).filter(Boolean).map(p => logo(p, () => ouvrir(p))),
    el("button", { className: "logo plus", textContent: "+ Ajouter", onclick: () => montrer("applis") }));

  $("toutes").replaceChildren(...plateformes().map(p => {
    const fav = favoris.includes(p.id), co = comptes[p.id] === "connecte";
    const etoile = el("button", { className: "etoile", textContent: fav ? "★" : "☆", title: fav ? "Retirer de l'accueil" : "Mettre sur l'accueil", onclick: () => {
      favoris = fav ? favoris.filter(x => x !== p.id) : [...favoris, p.id];
      ecrire("favoris", favoris);
      dessinerApplis();
      $("toutes").querySelector(`[data-id="${p.id}"] .etoile`).focus();
    } });
    etoile.setAttribute("aria-pressed", fav);
    etoile.setAttribute("aria-label", p.name + " en favori");
    const a = possede.includes(p.id);
    const coche = el("button", { className: "coche", textContent: "✓", title: a ? "Tu as un compte ici" : "J'ai un compte ici", onclick: () => {
      possede = a ? possede.filter(x => x !== p.id) : [...possede, p.id];
      ecrire("possede", possede);
      dessinerApplis();
      $("toutes").querySelector(`[data-id="${p.id}"] .coche`).focus();
    } });
    coche.setAttribute("role", "checkbox");
    coche.setAttribute("aria-checked", a);
    coche.setAttribute("aria-label", "J'ai un compte " + p.name);
    const bloc = el("div", { className: "appli" }, el("span", { className: "tuile" }, logo(p, () => ouvrir(p)), coche), el("div", {},
      el("button", { className: "co" + (co ? " oui" : ""), textContent: co ? "Connecté" : "Se connecter",
        title: co ? "Rouvrir la page de connexion" : "", onclick: () => lancer(p, null, true) }),
      p.perso ? el("button", { textContent: "Retirer", onclick: () => {
        perso = perso.filter(x => x.id !== p.id); favoris = favoris.filter(x => x !== p.id); delete comptes[p.id];
        ecrire("perso", perso); ecrire("favoris", favoris); ecrire("comptes", comptes);
        possede = possede.filter(x => x !== p.id); ecrire("possede", possede); dessinerApplis();
      } }) : null,
      etoile));
    bloc.dataset.id = p.id;
    bloc.draggable = true;
    return bloc;
  }));
}
/* Glisser-déposer pour changer l'ordre */
let glisse = null;
$("toutes").addEventListener("dragstart", e => {
  glisse = e.target.closest?.(".appli");
  if (!glisse) return;
  e.dataTransfer.effectAllowed = "move";
  e.dataTransfer.setData("text/plain", glisse.dataset.id);
  setTimeout(() => glisse?.classList.add("glisse")); // après la capture de l'image qui suit la souris
});
$("toutes").addEventListener("dragover", e => {
  if (!glisse) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "move";
  const cible = e.target.closest(".appli");
  if (!cible || cible === glisse) return;
  const avance = glisse.compareDocumentPosition(cible) & Node.DOCUMENT_POSITION_FOLLOWING;
  if (avance) cible.after(glisse); else cible.before(glisse);
});
$("toutes").addEventListener("drop", e => {
  if (!glisse) return;
  e.preventDefault();
  ordre = [...$("toutes").children].map(b => b.dataset.id);
  ecrire("ordre", ordre);
});
$("toutes").addEventListener("dragend", () => {
  glisse = null;
  dessinerApplis(); // déposé ailleurs ou annulé : on revient à l'ordre enregistré
  ecrire("favoris", favoris);
});

const dessinerReglages = () => {
  $("pub").setAttribute("aria-checked", pub);
  $("refus").setAttribute("aria-checked", refus);
};
$("pub").onclick = () => { pub = !pub; ecrire("pub", pub); dessinerReglages(); };
$("refus").onclick = () => { refus = !refus; ecrire("refus", refus); dessinerReglages(); };
dessinerReglages();
$("ajout").onsubmit = e => {
  e.preventDefault();
  const f = e.target, nom = f.nom.value.trim();
  let url;
  try { url = new URL(/^https?:\/\//i.test(f.url.value.trim()) ? f.url.value.trim() : "https://" + f.url.value.trim()); } catch { }
  if (!nom || !url || !url.hostname.includes(".")) {
    $("ajout-erreur").textContent = "Cette adresse n'est pas valide.";
    return;
  }
  $("ajout-erreur").textContent = "";
  const p = { id: "perso" + Date.now(), name: nom, logo: nom, bg: "#39424f", fg: "#fff", url: url.href, jw: [], gratuit: true, perso: true };
  perso.push(p); favoris.push(p.id);
  ecrire("perso", perso); ecrire("favoris", favoris);
  f.reset();
  dessinerApplis();
  toast(nom + " est sur l'accueil");
};

/* ---------- Affiches (recherche et cinéma) ---------- */
function affiche(t, infos, lieux, liste) {
  return el("button", { className: "affiche", onclick: () => fiche(t, liste) },
    el("div", { className: "img" }, t.affiche ? el("img", { src: image(t.affiche, "s332"), alt: "", loading: "lazy" }) : null),
    el("b", { textContent: t.titre }),
    el("small", { textContent: infos.filter(Boolean).join(" · ") }),
    el("small", { textContent: lieux.join(", ") }));
}

/* ---------- Cinéma ---------- */
let cinemaCharge = 0, filmsCine = [];
let salleChoisie = lire("salle", ""); // identifiant du cinéma choisi, "" = tous
const jourMoins = n => new Date(Date.now() - n * 864e5).toLocaleDateString("sv-SE"); // AAAA-MM-JJ

async function chargerCinema() {
  if (Date.now() - cinemaCharge < 3600e3) return; // programmation gardée une heure
  cinemaCharge = Date.now();
  if (!filmsCine.length) $("cine-etat").textContent = "Chargement…";
  const enSalle = { objectTypes: ["MOVIE"], monetizationTypes: ["CINEMA"] };
  const lots = await Promise.all([0, 100, 200, 300, 400, 500].map(debut => chercherTitres(enSalle, 100, debut)));
  if (lots.some(l => !l)) {
    cinemaCharge = 0; // on réessaiera à la prochaine ouverture
    if (!filmsCine.length) $("cine-etat").textContent = "Le programme des cinémas ne répond pas. Réessaie dans un instant.";
    return;
  }
  // Les films pas encore sortis sont écartés.
  const aujourdhui = jourMoins(0);
  filmsCine = [...new Map(lots.flat().map(t => [t.id, t])).values()].filter(t => t.seances.size && t.date && t.date <= aujourdhui);
  dessinerCinema();
}

function dessinerCinema() {
  const passe = (t, id) => [...t.seances.keys()].some(s => s.id === id);
  const salles = Object.values(CINEMAS).map(s => ({ ...s, nb: filmsCine.filter(t => passe(t, s.id)).length })).filter(s => s.nb);
  const choix = salles.find(s => s.id === salleChoisie); // un cinéma sans film revient à « tous »
  const bouton = (id, nom, nb) => {
    const actif = id === (choix ? choix.id : "");
    const e = el("button", { className: actif ? "actif" : "", textContent: nom + " (" + nb + ")", onclick: () => {
      salleChoisie = id;
      ecrire("salle", id);
      dessinerCinema();
      $("cine-salles").querySelector(".actif").focus({ focusVisible: false });
    } });
    e.setAttribute("aria-pressed", actif);
    return e;
  };
  $("cine-salles").replaceChildren(bouton("", "Tous les cinémas", filmsCine.length), ...salles.map(s => bouton(s.id, s.name, s.nb)));

  const limite = jourMoins(120), films = choix ? filmsCine.filter(t => passe(t, choix.id)) : filmsCine;
  const carteCine = t => affiche(t, [t.duree ? Math.floor(t.duree / 60) + " h " + String(t.duree % 60).padStart(2, "0") : "", t.date < limite ? t.annee : ""],
    [...t.seances.keys()].map(s => s.name));
  const nouveaux = films.filter(t => t.date >= limite), anciens = films.filter(t => t.date < limite);
  $("cine-recents").replaceChildren(...nouveaux.map(carteCine));
  $("cine-reprises").replaceChildren(...anciens.map(carteCine));
  $("t-reprises").hidden = !anciens.length;
  $("cine-etat").textContent = nouveaux.length ? "" : "Aucune sortie récente " + (choix ? "chez " + choix.name : "trouvée") + " pour le moment.";
}

/* ---------- Recherche ---------- */
let numero = 0, minuterie;
async function rechercher() {
  const q = $("q").value.trim(), n = ++numero;
  for (const b of $("filtres").children) b.classList.toggle("actif", b.dataset.f === filtre);
  $("direct").hidden = !q;
  if (!q) { $("resultats").replaceChildren(); $("etat").textContent = "Écris un titre : je te dis sur quelle plateforme il se trouve."; return; }

  const choix = { comptes: possede, favoris }[filtre]; // undefined = toutes
  if (choix && !choix.length) {
    $("direct").hidden = true;
    $("resultats").replaceChildren();
    $("etat").replaceChildren(filtre === "comptes" ? "Coche d'abord les plateformes où tu as un compte." : "Tu n'as pas encore de favoris.",
      el("button", { className: "bouton", textContent: "Choisir mes plateformes", onclick: () => montrer("applis") }));
    return;
  }
  const sources = plateformes().filter(p => !choix || choix.includes(p.id));
  const directs = sources.filter(p => p.search);
  $("direct").hidden = !directs.length;
  $("direct-liste").replaceChildren(...directs.map(p => logo(p, () => ouvrir(p, p.search + encodeURIComponent(q)))));

  $("etat").textContent = "Recherche…";
  const c = codes(sources);
  // Sans catalogue connu (france.tv, Twitch…), il reste la recherche directe ci-dessus.
  const titres = c.length ? await chercherTitres({ searchQuery: q, packages: c }, 30) : [];
  if (n !== numero) return; // une recherche plus récente est partie
  if (!titres) { $("resultats").replaceChildren(); $("etat").textContent = "La recherche ne répond pas. Vérifie ta connexion internet puis réessaie."; return; }
  const vus = titres.filter(t => plateformesDe(t, sources).length);
  $("etat").textContent = vus.length ? "" : choix
    ? "Rien sur ces plateformes. Essaie « Toutes les plateformes »." : "Aucun résultat dans les catalogues.";
  $("resultats").replaceChildren(...vus.map(t =>
    affiche(t, [t.type, t.annee], plateformesDe(t, sources).slice(0, 3).map(p => p.name), sources)));
}
$("q").oninput = () => { clearTimeout(minuterie); minuterie = setTimeout(rechercher, 350); };
$("filtres").onclick = e => {
  if (!e.target.dataset.f) return;
  filtre = e.target.dataset.f; ecrire("filtre", filtre); rechercher();
};

/* ---------- Navigation ---------- */
function montrer(vue) {
  for (const v of document.querySelectorAll(".vue")) v.hidden = v.id !== vue;
  for (const b of document.querySelectorAll("nav [data-vue]")) b.classList.toggle("actif", b.dataset.vue === vue);
  if (vue === "accueil") chargerAccueil();
  if (vue === "cinema") chargerCinema();
  if (vue === "recherche") { rechercher(); $("q").focus(); }
}
for (const b of document.querySelectorAll("nav [data-vue]")) b.onclick = () => montrer(b.dataset.vue);
$("plein").onclick = () => hote.postMessage({ cmd: "full" });

/* Flèches du clavier, comme une télécommande */
const FLECHES = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && !$("fiche").open) return montrer("accueil");
  const dir = FLECHES[e.key], actif = document.activeElement;
  if (!dir || e.altKey || e.ctrlKey) return;
  if (actif.tagName === "INPUT" && dir[0]) return; // déplacer le curseur dans le texte
  e.preventDefault();
  const zone = $("fiche").open ? $("fiche") : document;
  const cibles = [...zone.querySelectorAll("button:not(.fleche, .retirer), input")].filter(x => x !== actif && x.offsetParent !== null);
  if (actif === document.body) return cibles[0]?.focus();
  const a = actif.getBoundingClientRect();
  let mieux = null, score = Infinity;
  for (const x of cibles) {
    const r = x.getBoundingClientRect();
    const dx = r.left + r.width / 2 - a.left - a.width / 2, dy = r.top + r.height / 2 - a.top - a.height / 2;
    const avant = dir[0] ? dx * dir[0] : dy * dir[1];
    const cote = dir[0] ? Math.abs(dy) : Math.max(0, r.left - a.right, a.left - r.right) + Math.abs(dx) * .1;
    if (avant < 8 || (dir[0] && cote > a.height)) continue;
    const s = avant + cote * 3;
    if (s < score) { score = s; mieux = x; }
  }
  if (mieux) { mieux.focus({ focusVisible: true }); mieux.scrollIntoView({ block: "nearest", inline: "nearest" }); }
});

$("maj").onclick = () => hote.postMessage({ cmd: "restart" });

const heure = () => { $("heure").textContent = new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
setInterval(heure, 5000);
heure();
dessinerApplis();
dessinerReprises();
file = file.then(retrouver).catch(() => {});
montrer("accueil");
hote.postMessage({ cmd: "ready" });
