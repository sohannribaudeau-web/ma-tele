"use strict";
/* Ajouté aux pages des plateformes pour remplir le bandeau « Reprendre ». Il relève :
   - la vidéo longue en cours de lecture (titre, position) ;
   - la ligne « Continuer à regarder » quand la plateforme en affiche une.
   Rien ne quitte l'ordinateur d'ici : tout est transmis à Ma Télé. */
(() => {
  const hote = window.chrome?.webview, haut = window === window.top;
  if (haut && !hote) return;
  const envoyer = haut ? hote.postMessage.bind(hote) : null;
  const DUREE_MIN = 300, VU_MIN = 10; // secondes : écarte pubs et bandes-annonces
  const net = x => (x || "").replace(/\s+/g, " ").trim().slice(0, 150);

  /* Certains lecteurs sont cachés dans des composants (shadow DOM). */
  let racines = [document], tour = 0;
  function explorer() {
    racines = [document];
    for (let i = 0; i < racines.length && i < 60; i++)
      for (const e of racines[i].querySelectorAll("*")) if (e.shadowRoot) racines.push(e.shadowRoot);
  }
  const tous = sel => racines.flatMap(r => [...r.querySelectorAll(sel)]);
  const video = () => tous("video").find(v => !v.paused && v.readyState > 1 && isFinite(v.duration)
    && v.duration >= DUREE_MIN && v.duration < 6 * 3600 && v.getBoundingClientRect().width >= innerWidth * .4);

  if (!haut) { // lecteur dans un cadre : la page principale fera le relevé
    setInterval(() => {
      if (tour++ % 5 === 0) explorer();
      const v = video();
      if (v) window.top.postMessage({ mateleVideo: [v.currentTime, v.duration] }, "*");
    }, 2000);
    return;
  }

  let cadre = null;
  addEventListener("message", e => {
    const v = e.data?.mateleVideo;
    if (Array.isArray(v) && v.every(Number.isFinite)) cadre = { pos: v[0], dur: v[1], quand: Date.now() };
  });

  /* ---------- Titre de ce qui est lu ---------- */
  const TITRES = ['[data-uia="video-title"] h4', '[data-uia="video-title"]', ".atvwebplayersdk-title-text", ".title-field",
    '[data-testid="player-ux-asset-title"]', ".show-title-link"].join();
  const EPISODES = [".atvwebplayersdk-subtitle-text", ".subtitle-field", '[data-testid="player-ux-season-episode"]'].join();
  const ici = u => !u || String(u).includes(location.pathname); // les données peuvent dater de la page d'avant
  function decrits() { // données structurées de la page
    const d = { serie: [], noms: [], image: "" };
    const lire = (o, n) => {
      if (!o || typeof o !== "object" || n > 5) return;
      if (Array.isArray(o)) return o.forEach(x => lire(x, n + 1));
      const type = [].concat(o["@type"]).join();
      if (/TVEpisode|^Episode/.test(type) && ici(o.url || o["@id"])) {
        d.serie.push(net(o.partOfSeries?.name || o.partOfTVSeries?.name));
        if (o.episodeNumber) d.serie.push("S" + (o.partOfSeason?.seasonNumber || 1) + " E" + o.episodeNumber);
        d.image = d.image || [].concat(o.thumbnailUrl || o.image)[0];
      } else if (/TVSeries|Movie|VideoObject/.test(type) && ici(o.url || o["@id"])) d.noms.push(net(o.name));
      if (o["@graph"]) lire(o["@graph"], n + 1);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try { lire(JSON.parse(s.textContent), 0); } catch { }
    if (typeof d.image !== "string") d.image = d.image?.url || "";
    if (!d.image && ici(document.querySelector('meta[property="og:url"]')?.content)) d.image = document.querySelector('meta[property="og:image"]')?.content || "";
    return d;
  }
  let adresse = "", surs = new Set(), vu = 0, envoye = 0;
  // Texte d'un bloc avec une espace entre ses morceaux (« Lupin » « É3 »)
  const textes = e => { const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), l = []; while (w.nextNode()) l.push(w.currentNode.data); return l; };
  const morceaux = e => textes(e).join(" ");
  function relever() {
    const m = navigator.mediaSession?.metadata;
    for (const x of [...tous(TITRES).map(morceaux), ...tous(EPISODES).map(morceaux), m?.artist, m?.album, m?.title])
      if (net(x) && surs.size < 12) surs.add(net(x));
  }
  const titres = d => [...new Set([...d.serie, ...surs, net(document.title), ...d.noms,
    net(document.querySelector('meta[property="og:title"]')?.content), net(document.querySelector("h1")?.textContent)])].filter(Boolean).slice(0, 16);

  /* ---------- Ligne « Continuer à regarder » ---------- */
  const LIGNE = /^(reprendre|continuer|poursuivre|continue watching|keep watching|resume watching)/i;
  let derniere = "";
  function ligne() {
    for (const h of tous("h1,h2,h3,h4,[role=heading]")) {
      if (!LIGNE.test(net(h.textContent)) || net(h.textContent).length > 70) continue;
      // On remonte jusqu'au bloc qui contient les vignettes, sans englober la ligne suivante.
      let bloc = h, liens = [];
      for (let i = 0; i < 6 && bloc.parentElement && !liens.length; i++) {
        bloc = bloc.parentElement;
        if (bloc.querySelectorAll("h1,h2,[role=heading][aria-level='2']").length > 1 && i > 1) break;
        liens = [...bloc.querySelectorAll("a[href]")].filter(a => a.querySelector("img") || a.getAttribute("aria-label"));
      }
      // Un lien de lecture par vignette ; la vignette est le plus grand bloc qui ne contient que lui.
      liens = liens.filter(a => /^https?:/.test(a.href) && !a.contains(h) && !h.contains(a));
      const lecture = liens.filter(a => /\/(watch|play|player|videos?|episodes?|detail|lecture)\//i.test(a.pathname));
      if (lecture.length) liens = lecture;
      const vus = new Map(), chemins = new Set();
      for (const a of liens) {
        if (chemins.has(a.pathname + (a.search.match(/[?&](v|id)=[^&]*/) || [""])[0])) continue;
        chemins.add(a.pathname + (a.search.match(/[?&](v|id)=[^&]*/) || [""])[0]);
        let carte = a;
        while (carte.parentElement && !carte.parentElement.contains(h) && !liens.some(x => x.pathname !== a.pathname && carte.parentElement.contains(x))) carte = carte.parentElement;
        const texte = sel => [...carte.querySelectorAll(sel)].map(e => net(morceaux(e)));
        const feuilles = textes(carte).map(net);
        const noms = [...texte('a[href*="/series/"],a[href*="/serie/"],a[href*="/show/"],a[href*="/shows/"]'), ...texte("h3,h4,h5"),
          net(a.getAttribute("aria-label")), net(a.title), ...[...carte.querySelectorAll("img")].map(i => net(i.alt)), ...feuilles];
        const bons = [...new Set(noms)].filter(x => x.length > 1).slice(0, 12);
        const img = [...carte.querySelectorAll("img")].map(i => i.currentSrc || i.src).filter(u => /^https:/.test(u) && !/blur=/.test(u)).pop();
        if (bons.length) vus.set(a.href, { url: a.href, titres: bons, image: img || "" });
      }
      if (vus.size) return [...vus.values()].slice(0, 20);
    }
    return null;
  }

  setInterval(() => {
    if (document.hidden) return;
    if (tour++ % 5 === 0) explorer();
    if (adresse !== location.href) { adresse = location.href; surs = new Set(); vu = envoye = 0; }
    const v = video();
    const l = v ? { pos: v.currentTime, dur: v.duration } : cadre && Date.now() - cadre.quand < 4000 ? cadre : null;
    if (l) {
      vu += 2;
      if (vu > 4) relever(); // la page a eu le temps de changer de titre
      if (vu >= VU_MIN && Date.now() - envoye >= 10000) {
        envoye = Date.now();
        const d = decrits();
        envoyer({ matele: "lecture", titres: titres(d), image: d.image, pos: Math.round(l.pos), dur: Math.round(l.dur) });
      }
    } else if (tour % 2) {
      const r = ligne(), cle = JSON.stringify(r);
      if (r && cle !== derniere) { derniere = cle; envoyer({ matele: "ligne", elements: r }); }
    }
  }, 2000);
})();
