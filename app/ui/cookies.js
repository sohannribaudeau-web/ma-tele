/* Injecté dans les pages des plateformes quand « Refuser tous les cookies » est activé.
   Clique sur le bouton de refus du bandeau, puis s'arrête. N'accepte jamais rien. */
(() => {
  "use strict";
  // Boutons de refus des bandeaux les plus répandus
  const CONNUS = [
    "#onetrust-reject-all-handler", ".ot-pc-refuse-all-handler",
    "#didomi-notice-disagree-button", ".didomi-continue-without-agreeing",
    "[data-uia='cookie-disclosure-button-reject']", "#sp-cc-rejectall-link",
    "[data-a-target='consent-banner-decline']", "#CybotCookiebotDialogBodyButtonDecline",
    "[data-testid='uc-deny-all-button']", ".sp_choice_type_13"
  ].join();
  const TEXTE = /^(tout refuser|tout rejeter|rejeter|(cookies )?essentiels uniquement|(essential|necessary) (cookies )?only|refuser tout|refuser tous les cookies|refuser les cookies|refuser|je refuse|continuer sans accepter|refuser et continuer|refuser les cookies (non essentiels|optionnels)|reject all|reject all cookies|decline all|decline|reject|continue without accepting)$/i;
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const libelle = e => (e.innerText || e.value || "").replace(/[→>✕×]/g, "").replace(/\s+/g, " ").trim();

  // « Refuser » seul peut vouloir dire autre chose : il faut que le bloc parle de cookies.
  function parleDeCookies(e) {
    for (let n = e, i = 0; n && i < 10; i++) {
      if (n === document.body || n === document.documentElement) break;
      const t = n.textContent || "";
      if (t.length < 9000 && /cookie|traceur/i.test(t)) return true;
      n = n.parentElement || n.getRootNode().host;
    }
    // Bandeau affiché dans son propre cadre ou sur sa propre page
    return (window !== top || /^consent\./.test(location.hostname)) && /cookie|traceur/i.test(document.body.innerText);
  }
  function chercher(racine) {
    for (const e of racine.querySelectorAll(CONNUS)) if (visible(e)) return e;
    for (const e of racine.querySelectorAll("button, a, [role=button], input[type=submit]"))
      if (TEXTE.test(libelle(e)) && visible(e) && parleDeCookies(e)) return e;
    for (const e of racine.querySelectorAll("*")) {
      const trouve = e.shadowRoot && chercher(e.shadowRoot);
      if (trouve) return trouve;
    }
    return null;
  }
  let essais = 0, clics = 0;
  const t = setInterval(() => {
    if (++essais > 40) return clearInterval(t);  // environ 30 secondes
    if (!document.body) return;
    const b = chercher(document);
    if (!b) return;
    b.click();
    if (++clics >= 3) clearInterval(t);          // le bouton ne répond pas : on n'insiste pas
  }, 750);
})();
