using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("Installateur de Ma Télé")]

namespace MaTele
{
    /// <summary>
    /// ma_tele_installer.exe : contient toute l'application et l'installe pour l'utilisateur courant,
    /// sans droits administrateur.
    ///   /silencieux : sans fenêtre (mise à jour)     /relancer : ouvre l'application ensuite
    /// </summary>
    static class Installateur
    {
        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if (Array.IndexOf(args, "/silencieux") < 0)
            {
                Application.Run(new Fenetre());
                return 0;
            }
            bool ok = true;
            // L'application vient de se fermer : on laisse à son moteur le temps de s'arrêter.
            try { Install(TimeSpan.FromSeconds(40)); }
            catch (Exception) { ok = false; } // l'ancienne version est restée ou a été remise en place
            if (Array.IndexOf(args, "/relancer") >= 0) Launch();
            return ok ? 0 : 1;
        }

        public static void Launch()
        {
            string exe = Path.Combine(Commun.InstallDir, "MaTele.exe");
            if (File.Exists(exe))
                Process.Start(new ProcessStartInfo(exe) { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
        }

        /// <summary>Prépare la nouvelle version à côté, puis échange les dossiers : jamais d'installation à moitié faite.</summary>
        public static void Install(TimeSpan patience)
        {
            string target = Commun.InstallDir, fresh = target + ".nouveau", old = target + ".ancien";
            if (Directory.Exists(target) && !File.Exists(Path.Combine(target, Commun.Marker))
                && Directory.GetFileSystemEntries(target).Length > 0)
                throw new IOException("Le dossier " + target + " contient déjà autre chose.");

            Directory.CreateDirectory(Path.GetDirectoryName(target));
            // Échange interrompu la dernière fois (coupure de courant) : on récupère l'ancienne version.
            if (!Directory.Exists(target) && Directory.Exists(old)) Directory.Move(old, target);
            if (Directory.Exists(fresh)) Directory.Delete(fresh, true);
            if (Directory.Exists(old)) Directory.Delete(old, true);

            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("app.zip"))
            using (var zip = new ZipArchive(s)) zip.ExtractToDirectory(fresh);
            File.WriteAllText(Path.Combine(fresh, Commun.Marker), Infos.Version);

            if (Directory.Exists(target))
            {
                DateTime end = DateTime.UtcNow + patience;
                while (true)
                {
                    try { Directory.Move(target, old); break; }
                    catch (Exception ex)
                    {
                        if (!(ex is IOException) && !(ex is UnauthorizedAccessException)) throw;
                        if (DateTime.UtcNow > end)
                        {
                            Directory.Delete(fresh, true);
                            throw new IOException("Ma Télé est encore ouverte. Ferme-la, puis réessaie.");
                        }
                    }
                    Thread.Sleep(500);
                }
            }
            try { Directory.Move(fresh, target); }
            catch (Exception)
            {
                if (Directory.Exists(old)) Directory.Move(old, target);
                throw;
            }
            try { if (Directory.Exists(old)) Directory.Delete(old, true); }
            catch (Exception) { } // sera nettoyé la prochaine fois

            Shortcut(Commun.MenuShortcut);
            Register();
        }

        public static void Shortcut(string path)
        {
            // Créé avec un nom sans accent puis renommé : WScript gère mal les accents sur certains Windows.
            string temp = Path.Combine(Path.GetTempPath(), "matele_" + Guid.NewGuid().ToString("N") + ".lnk");
            Type type = Type.GetTypeFromProgID("WScript.Shell");
            object shell = Activator.CreateInstance(type);
            object link = type.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { temp });
            Action<string, string> set = (name, value) =>
                link.GetType().InvokeMember(name, BindingFlags.SetProperty, null, link, new object[] { value });
            set("TargetPath", Path.Combine(Commun.InstallDir, "MaTele.exe"));
            // Pas le dossier d'installation : il serait verrouillé pendant les mises à jour.
            set("WorkingDirectory", Environment.GetFolderPath(Environment.SpecialFolder.UserProfile));
            link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            File.Copy(temp, path, true);
            File.Delete(temp);
        }

        static void Register()
        {
            string exe = Path.Combine(Commun.InstallDir, "MaTele.exe");
            long size = 0;
            foreach (string f in Directory.GetFiles(Commun.InstallDir, "*", SearchOption.AllDirectories)) size += new FileInfo(f).Length;
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(Commun.UninstallKey))
            {
                k.SetValue("DisplayName", "Ma Télé");
                k.SetValue("DisplayVersion", Infos.Version);
                if (Infos.Editeur != "") k.SetValue("Publisher", Infos.Editeur);
                k.SetValue("DisplayIcon", exe);
                k.SetValue("InstallLocation", Commun.InstallDir);
                k.SetValue("UninstallString", "\"" + exe + "\" --desinstaller");
                k.SetValue("EstimatedSize", (int)(size / 1024), RegistryValueKind.DWord);
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
            }
        }

        public static bool HasWebView2()
        {
            const string id = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
            foreach (string key in new[] { @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\" + id, @"HKEY_LOCAL_MACHINE\SOFTWARE\" + id, @"HKEY_CURRENT_USER\Software\" + id })
            {
                var v = Registry.GetValue(key, "pv", null) as string;
                if (!string.IsNullOrEmpty(v) && v != "0.0.0.0") return true;
            }
            return false;
        }
    }

    class Fenetre : Form
    {
        readonly Label state;
        readonly CheckBox desktop;
        readonly Button go;
        readonly ProgressBar bar;
        bool installed;

        public Fenetre()
        {
            Text = "Installer Ma Télé";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Font = new Font("Segoe UI", 10f);
            BackColor = Color.FromArgb(15, 17, 21);
            ForeColor = Color.White;
            AutoScaleMode = AutoScaleMode.Dpi;
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 270);

            Controls.Add(new Label { Text = "Ma Télé", Font = new Font("Segoe UI", 24f, FontStyle.Bold), Location = new Point(28, 22), AutoSize = true });
            state = new Label
            {
                Text = "Version " + Infos.Version + ". Toutes tes plateformes dans une seule application.",
                ForeColor = Color.Gainsboro, Location = new Point(32, 80), Size = new Size(420, 52)
            };
            desktop = new CheckBox { Text = "Mettre un raccourci sur le bureau", Checked = true, Location = new Point(34, 138), AutoSize = true };
            bar = new ProgressBar { Style = ProgressBarStyle.Marquee, Location = new Point(34, 180), Size = new Size(412, 8), Visible = false };
            go = new Button
            {
                Text = "Installer", Location = new Point(296, 208), Size = new Size(150, 40), FlatStyle = FlatStyle.Flat,
                BackColor = Color.FromArgb(255, 122, 26), ForeColor = Color.Black, Font = new Font("Segoe UI", 10.5f, FontStyle.Bold)
            };
            go.FlatAppearance.BorderSize = 0;
            go.Click += async delegate { await Next(); };
            AcceptButton = go;
            Controls.AddRange(new Control[] { state, desktop, bar, go });
        }

        async Task Next()
        {
            if (installed) { Installateur.Launch(); Close(); return; }
            if (!Environment.Is64BitOperatingSystem) { state.Text = "Ma Télé a besoin d'un Windows 64 bits."; return; }

            go.Enabled = desktop.Enabled = false;
            bar.Visible = true;
            state.Text = "Installation en cours…";
            bool onDesktop = desktop.Checked;
            try
            {
                await Task.Run(() =>
                {
                    Installateur.Install(TimeSpan.FromSeconds(5));
                    if (onDesktop) Installateur.Shortcut(Commun.DesktopShortcut);
                });
                installed = true;
                go.Text = "Ouvrir Ma Télé";
                desktop.Visible = false;
                state.Text = "C'est installé ! Ma Télé est aussi dans le menu Démarrer.";
                if (!Installateur.HasWebView2())
                {
                    state.Text = "C'est installé, mais il manque Microsoft Edge WebView2, le composant qui affiche les sites.";
                    if (MessageBox.Show(this, "Ouvrir la page de Microsoft pour télécharger WebView2 ?\n(Choisis « Evergreen Bootstrapper ».)",
                        Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information) == DialogResult.Yes)
                        Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
                }
            }
            catch (Exception ex)
            {
                state.Text = ex.Message;
                go.Text = "Réessayer";
                desktop.Enabled = true;
            }
            bar.Visible = false;
            go.Enabled = true;
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (bar.Visible && e.CloseReason == CloseReason.UserClosing) e.Cancel = true; // installation en cours
            base.OnFormClosing(e);
        }
    }
}
