using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("Ma Télé")]

namespace MaTele
{
    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;

            if (args.Length == 1 && args[0] == "--desinstaller") { MiseAJour.Uninstall(); return; }

            var form = new MainForm(Commun.DataDir);
            Application.Run(form);
            MiseAJour.InstallIfReady(form.RestartAfterUpdate);
        }
    }

    /// <summary>Connexion en cours : comment reconnaître que l'utilisateur est bien connecté.</summary>
    class LoginWatch
    {
        public string PlatformId;
        public string HomeUrl;    // page principale de la plateforme
        public string Target;     // film/série demandé avant la connexion (facultatif)
        public string DoneUrl;    // regex d'une adresse accessible seulement une fois connecté
        public string CookieUrl;  // site dont on lit les cookies
        public string Cookie;     // regex du nom du cookie de session
        public string StartUrl;
        public bool SawLoginPage;
    }

    class MainForm : Form
    {
        const string AppHost = "matele.example";
        const string AppOrigin = "https://" + AppHost + "/";
        const string SearchApi = "https://apis.justwatch.com/graphql";

        static readonly HttpClient Http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        static readonly Color Dark = Color.FromArgb(15, 17, 21);

        readonly string dataDir;
        readonly JavaScriptSerializer json = new JavaScriptSerializer();
        readonly Panel content = new Panel { Dock = DockStyle.Fill, BackColor = Dark };
        readonly Panel bar = new Panel { Dock = DockStyle.Top, BackColor = Dark, Visible = false };
        readonly Label siteLabel = new Label
        {
            Dock = DockStyle.Fill, ForeColor = Color.Gainsboro,
            TextAlign = ContentAlignment.MiddleCenter, AutoEllipsis = true, UseMnemonic = false
        };
        readonly Button loginDone, forward;
        readonly Timer loginTimer = new Timer { Interval = 1500 };

        CoreWebView2Environment env;
        WebView2 home, player;
        CoreWebView2BrowserExtension blocker; // uBlock Origin, null si indisponible
        Task blockerReady;
        LoginWatch login;
        bool checkingLogin, forgetHistory;
        string backFrom;      // page affichée lors du dernier retour
        DateTime backAt;
        string siteName = "";

        bool userFull, videoFull, isFull;
        Rectangle savedBounds;
        FormWindowState savedState;

        [DllImport("dwmapi.dll")]
        static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

        public bool RestartAfterUpdate { get; private set; }

        public MainForm(string dataDir)
        {
            this.dataDir = dataDir;
            Text = "Ma Télé";
            BackColor = Dark;
            Font = new Font("Segoe UI", 10f);
            AutoScaleMode = AutoScaleMode.Dpi;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(1280, 720);
            MinimumSize = new Size(760, 480);
            WindowState = FormWindowState.Maximized;

            bar.Height = LogicalToDeviceUnits(42);
            bar.Controls.Add(siteLabel);
            loginDone = BarButton("✓  J'ai terminé la connexion", DockStyle.Right, 230, delegate { FinishLogin(); });
            loginDone.BackColor = Color.FromArgb(24, 110, 72);
            BarButton("Plein écran", DockStyle.Right, 110, delegate { ToggleFull(); });
            BarButton("⟳", DockStyle.Left, 46, delegate { if (Ready(player)) player.Reload(); });
            forward = BarButton("→", DockStyle.Left, 46, delegate { if (Ready(player)) player.GoForward(); });
            BarButton("←", DockStyle.Left, 46, delegate { Back(); });
            BarButton("⌂  Accueil", DockStyle.Left, 110, delegate { GoHome(); });

            Controls.Add(content);
            Controls.Add(bar);

            loginTimer.Tick += delegate { CheckLogin(); };
            Load += async delegate { await StartHome(); await WatchUpdates(); };
        }

        static bool Ready(WebView2 v) { return v != null && v.CoreWebView2 != null; }

        Button BarButton(string text, DockStyle dock, int width, EventHandler click)
        {
            var b = new Button
            {
                Text = text, Dock = dock, Width = LogicalToDeviceUnits(width),
                FlatStyle = FlatStyle.Flat, ForeColor = Color.White, TabStop = false
            };
            b.FlatAppearance.BorderSize = 0;
            b.FlatAppearance.MouseOverBackColor = Color.FromArgb(52, 58, 70);
            b.Click += click;
            bar.Controls.Add(b);
            return b;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int on = 1;
            DwmSetWindowAttribute(Handle, 20, ref on, 4); // barre de titre sombre
        }

        // ---------- Accueil ----------

        async Task StartHome()
        {
            try
            {
                // Accélération graphique désactivée : affichage et vidéo passent par le processeur.
                // Pour la réactiver, retirer « --disable-gpu » puis relancer compiler.ps1.
                var options = new CoreWebView2EnvironmentOptions("--disable-gpu") { AreBrowserExtensionsEnabled = true };
                env = await CoreWebView2Environment.CreateAsync(null, dataDir, options);
                home = NewView();
                await home.EnsureCoreWebView2Async(env);
            }
            catch (Exception ex)
            {
                MessageBox.Show(this,
                    "Impossible de démarrer le moteur d'affichage (Microsoft Edge WebView2).\n\n" + ex.Message,
                    "Ma Télé", MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
                return;
            }

            CoreWebView2 core = home.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.SetVirtualHostNameToFolderMapping(AppHost,
                Path.Combine(Application.StartupPath, "ui"), CoreWebView2HostResourceAccessKind.Deny);
            // L'accueil n'affiche que nos fichiers : jamais un site externe.
            core.NavigationStarting += (s, e) => { if (!e.Uri.StartsWith(AppOrigin)) e.Cancel = true; };
            core.NewWindowRequested += (s, e) => { e.Handled = true; };
            core.WebMessageReceived += OnHomeMessage;
            blockerReady = LoadBlocker(core.Profile);
            core.Navigate(AppOrigin + "index.html");
            home.Focus();
        }

        /// <summary>Cherche une mise à jour peu après le démarrage, puis toutes les six heures.</summary>
        async Task WatchUpdates()
        {
            await Task.Delay(5000);
            while (!IsDisposed)
            {
                if (await MiseAJour.Check() && !IsDisposed) PostUpdate();
                await Task.Delay(TimeSpan.FromHours(6));
            }
        }

        void PostUpdate()
        {
            PostHome("{\"type\":\"update\",\"version\":" + json.Serialize(MiseAJour.ReadyVersion) + "}");
        }

        /// <summary>Installe uBlock Origin (dossier « bloqueur ») dans le profil, une seule fois.</summary>
        async Task LoadBlocker(CoreWebView2Profile profile)
        {
            const string name = "uBlock Origin";
            string dir = Path.Combine(Application.StartupPath, "bloqueur");
            string manifest = Path.Combine(dir, "manifest.json"), mark = Path.Combine(dataDir, "bloqueur.txt");
            try
            {
                // Réinstallé seulement si l'appli a été déplacée ou uBlock mis à jour.
                string wanted = dir + "|" + File.GetLastWriteTimeUtc(manifest).Ticks;
                bool same = File.Exists(mark) && File.ReadAllText(mark) == wanted;
                CoreWebView2BrowserExtension found = null;
                foreach (CoreWebView2BrowserExtension x in await profile.GetBrowserExtensionsAsync())
                    if (x.Name == name) found = x;
                if (found != null && !same) { await found.RemoveAsync(); found = null; }
                if (found == null)
                {
                    found = await profile.AddBrowserExtensionAsync(dir);
                    File.WriteAllText(mark, wanted);
                }
                blocker = found;
            }
            catch (Exception) { blocker = null; } // signalé dans la barre à l'ouverture d'un site
        }

        /// <summary>Active ou coupe le bloqueur. Renvoie false s'il est demandé mais indisponible.</summary>
        async Task<bool> SetBlocker(bool on)
        {
            await blockerReady;
            if (blocker == null) return !on;
            try
            {
                if (blocker.IsEnabled != on) await blocker.EnableAsync(on);
                return true;
            }
            catch (Exception) { return !on; }
        }

        static bool Flag(Dictionary<string, object> m, string key)
        {
            object v;
            return m.TryGetValue(key, out v) && v is bool && (bool)v;
        }

        WebView2 NewView()
        {
            var v = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Dark };
            v.KeyDown += OnViewKeyDown;
            content.Controls.Add(v);
            return v;
        }

        void OnViewKeyDown(object sender, KeyEventArgs e)
        {
            if (e.KeyCode == Keys.F11) { e.Handled = true; BeginInvoke((Action)ToggleFull); }
            else if (e.Alt && e.KeyCode == Keys.Left && sender == player) { e.Handled = true; BeginInvoke((Action)Back); }
            else if (e.Alt && e.KeyCode == Keys.Home) { e.Handled = true; BeginInvoke((Action)GoHome); }
        }

        void OnHomeMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (!e.Source.StartsWith(AppOrigin)) return;
            var m = json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
            switch (Str(m, "cmd"))
            {
                case "query": Query(Str(m, "id"), Str(m, "body")); break;
                case "full": ToggleFull(); break;
                case "ready":
                    PostHome("{\"type\":\"version\",\"version\":" + json.Serialize(Infos.Version) + "}");
                    if (MiseAJour.ReadyVersion != null) PostUpdate();
                    break;
                case "restart":
                    RestartAfterUpdate = true;
                    BeginInvoke((Action)Close);
                    break;
                case "open":
                    // Hors du gestionnaire d'évènement : on crée une autre vue.
                    BeginInvoke((Action)(() => Open(m)));
                    break;
            }
        }

        static string Str(Dictionary<string, object> m, string key)
        {
            object v;
            return m != null && m.TryGetValue(key, out v) ? v as string : null;
        }

        async void Query(string id, string body)
        {
            string result = "null";
            try
            {
                using (var c = new StringContent(body, Encoding.UTF8, "application/json"))
                using (HttpResponseMessage r = await Http.PostAsync(SearchApi, c))
                {
                    string text = Encoding.UTF8.GetString(await r.Content.ReadAsByteArrayAsync());
                    if (r.IsSuccessStatusCode && text.StartsWith("{")) result = text;
                }
            }
            catch (HttpRequestException) { }     // hors ligne : l'interface affiche un message
            catch (TaskCanceledException) { }    // délai dépassé
            if (IsDisposed) return;
            try { PostHome("{\"type\":\"result\",\"id\":" + json.Serialize(id) + ",\"data\":" + result + "}"); }
            catch (ArgumentException) { PostHome("{\"type\":\"result\",\"id\":" + json.Serialize(id) + ",\"data\":null}"); }
        }

        void PostHome(string message)
        {
            if (!Ready(home)) return;
            if (home.CoreWebView2.IsSuspended) home.CoreWebView2.Resume();
            home.CoreWebView2.PostWebMessageAsJson(message);
        }

        // ---------- Plateformes ----------

        static bool IsWeb(string url)
        {
            Uri u;
            return Uri.TryCreate(url, UriKind.Absolute, out u) && (u.Scheme == "https" || u.Scheme == "http");
        }

        async void Open(Dictionary<string, object> m)
        {
            string url = Str(m, "url"), target = Str(m, "target");
            if (!IsWeb(url) || player != null) return;
            if (!IsWeb(target)) target = null;

            siteName = Str(m, "name") ?? "";
            login = null;
            string start = target ?? url;
            object raw;
            if (m.TryGetValue("login", out raw) && raw is Dictionary<string, object>)
            {
                var l = (Dictionary<string, object>)raw;
                login = new LoginWatch
                {
                    PlatformId = Str(m, "id"), HomeUrl = url, Target = target,
                    StartUrl = IsWeb(Str(l, "url")) ? Str(l, "url") : url,
                    DoneUrl = Str(l, "done"), CookieUrl = Str(l, "cookieUrl"), Cookie = Str(l, "cookie")
                };
                start = login.StartUrl;
            }

            WebView2 p = player = NewView();
            loginDone.Visible = login != null;
            siteLabel.Text = siteName;
            bar.Visible = true;
            home.Visible = false;
            p.BringToFront();
            try { await p.EnsureCoreWebView2Async(env); }
            catch (Exception)
            {
                if (player == p) GoHome(); // fermé pendant l'ouverture, ou moteur indisponible
                return;
            }
            if (player != p) return;

            CoreWebView2 core = p.CoreWebView2;
            core.NewWindowRequested += OnNewWindow;
            core.ContainsFullScreenElementChanged += delegate
            {
                videoFull = core.ContainsFullScreenElement;
                ApplyFull();
            };
            core.SourceChanged += delegate { ShowSite(core.Source); CheckLogin(); };
            forward.Enabled = false;
            core.HistoryChanged += delegate { forward.Enabled = core.CanGoForward; };
            core.NavigationCompleted += async delegate
            {
                if (!forgetHistory) return;
                forgetHistory = false;
                // Après la connexion, « retour » ne doit pas ramener au formulaire.
                try { await core.CallDevToolsProtocolMethodAsync("Page.resetNavigationHistory", "{}"); }
                catch (Exception) { } // page fermée entre-temps
            };
            if (!await SetBlocker(Flag(m, "block")) && player == p)
                siteName += " (bloqueur de pub indisponible)";
            if (player != p) return;
            if (Flag(m, "refuse"))
            {
                await core.AddScriptToExecuteOnDocumentCreatedAsync(
                    File.ReadAllText(Path.Combine(Application.StartupPath, "ui", "cookies.js")));
                if (player != p) return;
            }
            core.Navigate(start);
            p.Focus();
            if (login != null) loginTimer.Start();

            // L'accueil est mis en veille pendant la lecture pour libérer la mémoire.
            try { await home.CoreWebView2.TrySuspendAsync(); }
            catch (Exception) { } // simple optimisation : sans effet si refusée
        }

        void ShowSite(string source)
        {
            Uri u;
            if (Uri.TryCreate(source, UriKind.Absolute, out u) && u.Host != "")
                siteLabel.Text = siteName + "   ·   " + u.Host;
        }

        /// <summary>Page précédente ; s'il n'y en a pas, retour dans l'application là où on était.</summary>
        void Back()
        {
            if (player == null) return;
            if (!Ready(player) || !player.CanGoBack) { GoHome(); return; }
            // Certaines pages renvoient aussitôt vers la suivante : le deuxième appui sort du piège.
            string here = player.CoreWebView2.Source;
            bool stuck = here == backFrom && (DateTime.UtcNow - backAt).TotalSeconds < 4;
            backFrom = here;
            backAt = DateTime.UtcNow;
            if (stuck) GoHome();
            else player.GoBack();
        }

        void GoHome()
        {
            if (player == null) return;
            backFrom = null;
            forgetHistory = false;
            loginTimer.Stop();
            login = null;
            WebView2 old = player;
            player = null;
            videoFull = false;
            bar.Visible = false;
            home.Visible = true;
            content.Controls.Remove(old);
            old.Dispose(); // ferme la page : aucune plateforme ne tourne en arrière-plan
            ApplyFull();
            home.Focus();
        }

        // ---------- Connexion ----------

        async void CheckLogin()
        {
            LoginWatch l = login;
            if (l == null || checkingLogin || !Ready(player)) return;
            checkingLogin = true;
            try
            {
                CoreWebView2 core = player.CoreWebView2;
                string source = core.Source;
                bool done = l.DoneUrl != null && Regex.IsMatch(source, l.DoneUrl);
                if (!done && l.Cookie != null)
                {
                    foreach (CoreWebView2Cookie c in await core.CookieManager.GetCookiesAsync(l.CookieUrl))
                        if (Regex.IsMatch(c.Name, l.Cookie) && c.Value != "") { done = true; break; }
                }
                if (login != l) return;
                if (done) FinishLogin();
                else if (IsWeb(source)) l.SawLoginPage = true;
            }
            catch (Exception)
            {
                // La vue a été fermée pendant la vérification ; le bouton manuel reste disponible.
            }
            finally { checkingLogin = false; }
        }

        void FinishLogin()
        {
            LoginWatch l = login;
            if (l == null) return;
            login = null;
            loginTimer.Stop();
            loginDone.Visible = false;
            bool returnHome = l.Target == null && l.SawLoginPage;
            PostHome("{\"type\":\"connected\",\"id\":" + json.Serialize(l.PlatformId) + "}");
            if (returnHome) BeginInvoke((Action)GoHome);
            else if (Ready(player))
            {
                forgetHistory = true;
                player.CoreWebView2.Navigate(l.Target ?? l.HomeUrl);
            }
        }

        async void OnNewWindow(object sender, CoreWebView2NewWindowRequestedEventArgs e)
        {
            if (!e.WindowFeatures.HasSize)
            {
                e.Handled = true;
                if (IsWeb(e.Uri)) ((CoreWebView2)sender).Navigate(e.Uri);
                return;
            }
            // Vraie fenêtre surgissante (« Se connecter avec Google / Apple »).
            CoreWebView2Deferral deferral = e.GetDeferral();
            e.Handled = true;
            var form = new Form
            {
                Text = siteName, Icon = Icon, BackColor = Dark, ShowInTaskbar = false,
                ClientSize = new Size(LogicalToDeviceUnits(520), LogicalToDeviceUnits(680)),
                StartPosition = FormStartPosition.CenterParent
            };
            var view = new WebView2 { Dock = DockStyle.Fill };
            form.Controls.Add(view);
            form.FormClosed += delegate { view.Dispose(); form.Dispose(); };
            form.Show(this);
            try
            {
                await view.EnsureCoreWebView2Async(env);
                CoreWebView2 core = view.CoreWebView2;
                core.WindowCloseRequested += delegate { form.BeginInvoke((Action)form.Close); };
                core.SourceChanged += delegate
                {
                    Uri u;
                    if (Uri.TryCreate(core.Source, UriKind.Absolute, out u)) form.Text = siteName + " · " + u.Host;
                };
                e.NewWindow = core;
            }
            catch (Exception) { if (!form.IsDisposed) form.Close(); }
            finally { deferral.Complete(); }
        }

        // ---------- Plein écran ----------

        void ToggleFull() { userFull = !userFull; ApplyFull(); }

        void ApplyFull()
        {
            bool want = userFull || videoFull;
            bar.Visible = player != null && !videoFull;
            if (want == isFull) return;
            isFull = want;
            if (want)
            {
                savedState = WindowState;
                Rectangle screen = Screen.FromControl(this).Bounds;
                savedBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                FormBorderStyle = FormBorderStyle.None;
                WindowState = FormWindowState.Normal;
                Bounds = screen;
            }
            else
            {
                FormBorderStyle = FormBorderStyle.Sizable;
                Bounds = savedBounds;
                WindowState = savedState;
            }
        }
    }
}
