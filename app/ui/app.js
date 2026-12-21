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

const plateformes = () => PLATEFORMES.concat(perso);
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
  } else if (m.type === "connected") {
    comptes[m.id] = "connecte";
    ecrire("comptes", comptes);
    if (!possede.includes(m.id)) { possede.push(m.id); ecrire("possede", possede); }
    dessinerApplis();
    toast("Connecté à " + (trouver(m.id)?.name || "la plateforme"));
  }
});

/* ---------- Ouvrir une plateforme ---------- */
function lancer(p, cible, connexion) {
  if ($("fiche").open) $("fiche").close();
  hote.postMessage({ cmd: "open", id: p.id, name: p.name, url: p.url, target: cible || null, refuse: refus, block: pub, login: connexion ? (p.login || {}) : null });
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
 id objectType content(country:FR,language:"fr"){title originalReleaseYear originalReleaseDate runtime posterUrl shortDescription backdrops{backdropUrl}}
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
    return { id: n.id, titre: c.title, annee: c.originalReleaseYear, date: c.originalReleaseDate || "", duree: c.runtime, seances, type: n.objectType === "SHOW" ? "Série" : "Film",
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
  $("une").replaceChildren(...une.map(carte));
  $("series").replaceChildren(...s.slice(4).map(carte));
  $("films").replaceChildren(...m.slice(4).map(carte));
  $("t-series").hidden = s.length < 5;
  $("t-films").hidden = m.length < 5;
  hero(0);
}
setInterval(() => {
  if (!document.hidden && !$("accueil").hidden && !$("fiche").open && une.length) hero((posHero + 1) % une.length);
}, 10000);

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
    return bloc;
  }));
}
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
let cinemaCharge = 0;
async function chargerCinema() {
  if (Date.now() - cinemaCharge < 3600e3) return; // programmation gardée une heure
  cinemaCharge = Date.now();
  if (!$("cine-recents").children.length) $("cine-etat").textContent = "Chargement…";
  const jour = ms => new Date(Date.now() - ms).toLocaleDateString("sv-SE"); // AAAA-MM-JJ
  const aujourdhui = jour(0), limite = jour(120 * 864e5);
  const enSalle = { objectTypes: ["MOVIE"], monetizationTypes: ["CINEMA"] };
  const recents = { ...enSalle, releaseYear: { min: +limite.slice(0, 4) } };
  const lots = await Promise.all([chercherTitres(recents, 100), chercherTitres(recents, 100, 100), chercherTitres(enSalle, 100)]);
  if (lots.some(l => !l)) {
    cinemaCharge = 0; // on réessaiera à la prochaine ouverture
    if (!$("cine-recents").children.length) $("cine-etat").textContent = "Le programme des cinémas ne répond pas. Réessaie dans un instant.";
    return;
  }
  // Un même film peut être dans plusieurs lots ; ceux qui ne sont pas encore sortis sont écartés.
  const films = [...new Map(lots.flat().map(t => [t.id, t])).values()].filter(t => t.seances.size && t.date && t.date <= aujourdhui);
  const carteCine = t => affiche(t, [t.duree ? Math.floor(t.duree / 60) + " h " + String(t.duree % 60).padStart(2, "0") : "", t.date < limite ? t.annee : ""],
    [...t.seances.keys()].map(s => s.name));
  const nouveaux = films.filter(t => t.date >= limite), anciens = films.filter(t => t.date < limite);
  $("cine-recents").replaceChildren(...nouveaux.map(carteCine));
  $("cine-reprises").replaceChildren(...anciens.map(carteCine));
  $("t-reprises").hidden = !anciens.length;
  $("cine-etat").textContent = nouveaux.length ? "Films programmés chez UGC, Pathé, CGR, mk2 et au Grand Rex." : "Aucun film trouvé pour le moment.";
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
  const cibles = [...zone.querySelectorAll("button:not(.fleche), input")].filter(x => x !== actif && x.offsetParent !== null);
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
montrer("accueil");
hote.postMessage({ cmd: "ready" });
