"use strict";
/* Liste des plateformes.
   jw     : noms de la plateforme dans le moteur de recherche (JustWatch)
   court  : code court utilisé pour filtrer les tendances
   search : recherche directe sur le site (utile pour ce que JustWatch ne connaît pas)
   login  : page de connexion + comment reconnaître que la connexion a réussi
   gratuit: utilisable sans compte */
const PLATEFORMES = [
  { id: "netflix", name: "Netflix", logo: "NETFLIX", bg: "#fff", fg: "#d8000f", css: "impact", url: "https://www.netflix.com/browse",
    jw: ["netflix", "netflixbasicwithads"], court: ["nfx"], search: "https://www.netflix.com/search?q=",
    login: { url: "https://www.netflix.com/login", done: "^https://www\\.netflix\\.com/([a-z-]+/)?(browse|profiles|ManageProfiles)" } },
  { id: "prime", name: "Prime Video", logo: "prime video", bg: "#0f79ea", fg: "#fff", url: "https://www.primevideo.com/",
    jw: ["amazonprimevideo", "amazonprimevideowithads"], court: ["prv"], search: "https://www.primevideo.com/search?phrase=",
    login: { cookieUrl: "https://www.primevideo.com/", cookie: "^(at|x)-(main|acb)" } },
  { id: "disney", name: "Disney+", logo: "Disney+", bg: "linear-gradient(135deg,#0b2a5b,#0e7f9b)", fg: "#fff", css: "serif", url: "https://www.disneyplus.com/home",
    jw: ["disneyplus"], court: ["dnp"],
    login: { url: "https://www.disneyplus.com/identity/login", done: "^https://www\\.disneyplus\\.com/([a-z-]+/)?(home|select-profile|browse)" } },
  { id: "youtube", name: "YouTube", logo: "▶ YouTube", bg: "#fff", fg: "#e00", css: "serre", url: "https://www.youtube.com/", gratuit: true,
    jw: ["youtubered"], search: "https://www.youtube.com/results?search_query=",
    login: { url: "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F", cookieUrl: "https://www.youtube.com/", cookie: "^LOGIN_INFO$" } },
  { id: "crunchyroll", name: "Crunchyroll", logo: "crunchyroll", bg: "#ff5e00", fg: "#fff", css: "serre", url: "https://www.crunchyroll.com/fr/",
    jw: ["crunchyroll"], court: ["cru"], search: "https://www.crunchyroll.com/fr/search?q=",
    login: { url: "https://www.crunchyroll.com/login", cookieUrl: "https://www.crunchyroll.com/", cookie: "^etp_rt$" } },
  { id: "novo19", name: "NOVO19", logo: "NOVO19", bg: "#e6ff3f", fg: "#111", css: "noir", url: "https://novo19.ouest-france.fr/", gratuit: true,
    jw: ["novo19"], court: ["nvn"], login: {} },
  { id: "canal", name: "Canal+", logo: "CANAL+", bg: "#000", fg: "#fff", css: "noir", url: "https://www.canalplus.com/",
    jw: ["canalplus", "canalseries"], court: ["cpd"], login: {} },
  { id: "hbomax", name: "HBO Max", logo: "HBO max", bg: "linear-gradient(135deg,#17181d,#4a4d57)", fg: "#fff", css: "noir", url: "https://play.hbomax.com/",
    jw: ["max"], court: ["mxx"], login: {} },
  { id: "appletv", name: "Apple TV", logo: "Apple TV", bg: "#101010", fg: "#fff", url: "https://tv.apple.com/fr",
    jw: ["appletvplus"], court: ["atp"], login: {} },
  { id: "paramount", name: "Paramount+", logo: "Paramount+", bg: "#0064ff", fg: "#fff", css: "serif", url: "https://www.paramountplus.com/fr/",
    jw: ["paramountplus", "paramountpluspremium"], court: ["pmp"], login: {} },
  { id: "tf1", name: "TF1+", logo: "TF1+", bg: "linear-gradient(90deg,#0a2bff,#e5003c)", fg: "#fff", css: "noir", url: "https://www.tf1.fr/", gratuit: true,
    jw: ["tf1"], court: ["tf1"], login: {} },
  { id: "m6", name: "M6+", logo: "M6+", bg: "#e3003f", fg: "#fff", css: "noir", url: "https://www.m6.fr/", gratuit: true,
    jw: ["sixplay"], court: ["sxp"], login: {} },
  { id: "francetv", name: "france.tv", logo: "france•tv", bg: "#1b1f3b", fg: "#fff", css: "serre", url: "https://www.france.tv/", gratuit: true,
    jw: [], search: "https://www.france.tv/recherche/?q=", login: {} },
  { id: "arte", name: "ARTE", logo: "arte", bg: "#fa481c", fg: "#fff", css: "noir", url: "https://www.arte.tv/fr/", gratuit: true,
    jw: ["arte"], court: ["art"], search: "https://www.arte.tv/fr/search/?q=", login: {} },
  { id: "twitch", name: "Twitch", logo: "twitch", bg: "#9146ff", fg: "#fff", css: "noir", url: "https://www.twitch.tv/", gratuit: true,
    jw: [], search: "https://www.twitch.tv/search?term=",
    login: { url: "https://www.twitch.tv/login", cookieUrl: "https://www.twitch.tv/", cookie: "^auth-token$" } },
  { id: "adn", name: "ADN", logo: "ADN", bg: "#0085ca", fg: "#fff", css: "noir", url: "https://animationdigitalnetwork.com/",
    jw: [], login: {} },
  { id: "molotov", name: "Molotov", logo: "molotov", bg: "#ffce00", fg: "#111", css: "noir", url: "https://www.molotov.tv/",
    jw: ["molotovtv"], court: ["mlt"], login: {} },
  { id: "pluto", name: "Pluto TV", logo: "pluto tv", bg: "#fff200", fg: "#111", css: "noir", url: "https://pluto.tv/fr", gratuit: true,
    jw: ["plutotv"], court: ["ptv"], login: {} },
  { id: "rmc", name: "RMC+", logo: "RMC+", bg: "#d10a2c", fg: "#fff", css: "noir", url: "https://www.rmcplus.fr/", gratuit: true,
    jw: [], login: {} },
  { id: "mubi", name: "MUBI", logo: "MUBI", bg: "#001489", fg: "#fff", css: "noir", url: "https://mubi.com/fr",
    jw: ["mubi"], court: ["mbi"], login: {} },
  { id: "dazn", name: "DAZN", logo: "DAZN", bg: "#f8f8f5", fg: "#0c161c", css: "noir", url: "https://www.dazn.com/fr-FR/home",
    jw: ["dazn"], court: ["dzn"], login: {} }
];
/* Cinémas dont on connaît les films programmés */
const CINEMAS = {
  ugc: { id: "ugc", name: "UGC", logo: "UGC", bg: "#0b4ea2", fg: "#fff", css: "noir" },
  pathecinemas: { id: "pathe", name: "Pathé", logo: "Pathé", bg: "#ffc400", fg: "#111", css: "noir" },
  cgrcinemas: { id: "cgr", name: "CGR", logo: "CGR", bg: "#d5001c", fg: "#fff", css: "noir" },
  mk2: { id: "mk2", name: "mk2", logo: "mk2", bg: "#f4f4f4", fg: "#111", css: "noir" },
  legrandrex: { id: "rex", name: "Grand Rex", logo: "Grand Rex", bg: "#7a0f1e", fg: "#ffe2a8", css: "serif" }
};
const FAVORIS_DEPART = ["netflix", "prime", "disney", "youtube", "crunchyroll", "novo19"];
