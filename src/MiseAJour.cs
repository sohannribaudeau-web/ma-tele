using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Security.Cryptography;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace MaTele
{
    /// <summary>
    /// Cherche une version plus récente dans les « Releases » GitHub, la télécharge en arrière-plan
    /// et l'installe à la fermeture de l'application.
    /// </summary>
    static class MiseAJour
    {
        const string AssetName = "ma_tele_installer.exe";
        const long MaxSize = 200L * 1024 * 1024;

        static string installer, hash;

        /// <summary>Version téléchargée et prête à être installée, ou null.</summary>
        public static string ReadyVersion { get; private set; }

        static bool Enabled
        {
            get { return Infos.ApiUrl != "" && File.Exists(Path.Combine(Application.StartupPath, Commun.Marker)); }
        }

        /// <summary>Renvoie true si une nouvelle version vient d'être préparée.</summary>
        public static async Task<bool> Check()
        {
            if (!Enabled) return false;
            try
            {
                using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) })
                {
                    http.DefaultRequestHeaders.Add("User-Agent", "MaTele/" + Infos.Version);
                    http.DefaultRequestHeaders.Add("Accept", "application/vnd.github+json");
                    var release = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(
                        await http.GetStringAsync(Infos.ApiUrl));

                    Version latest;
                    if (!Version.TryParse(Text(release, "tag_name").TrimStart('v'), out latest)) return false;
                    if (latest <= new Version(Infos.Version) || latest.ToString() == ReadyVersion) return false;

                    foreach (object o in (System.Collections.ArrayList)release["assets"])
                    {
                        var asset = (Dictionary<string, object>)o;
                        string url = Text(asset, "browser_download_url"), digest = Text(asset, "digest");
                        if (Text(asset, "name") != AssetName) continue;
                        // Uniquement depuis notre dépôt, et seulement avec une empreinte à vérifier.
                        if (!url.StartsWith(Infos.DownloadPrefix, StringComparison.Ordinal) || !digest.StartsWith("sha256:")) return false;

                        string folder = Path.Combine(Path.GetTempPath(), "MaTele-maj");
                        string file = Path.Combine(folder, "ma_tele_installer_" + latest + ".exe");
                        string wanted = digest.Substring(7);
                        Directory.CreateDirectory(folder);
                        if (!Matches(file, wanted))
                        {
                            foreach (string old in Directory.GetFiles(folder)) File.Delete(old);
                            await Download(http, url, file);
                            if (!Matches(file, wanted)) { File.Delete(file); return false; }
                        }
                        installer = file;
                        hash = wanted;
                        ReadyVersion = latest.ToString();
                        return true;
                    }
                }
            }
            catch (Exception) { } // hors ligne ou GitHub indisponible : on réessaiera plus tard
            return false;
        }

        static string Text(Dictionary<string, object> d, string key)
        {
            object v;
            return d.TryGetValue(key, out v) ? v as string ?? "" : "";
        }

        static async Task Download(HttpClient http, string url, string file)
        {
            using (HttpResponseMessage r = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead))
            {
                r.EnsureSuccessStatusCode();
                if (r.Content.Headers.ContentLength > MaxSize) throw new IOException("Fichier trop gros.");
                using (Stream from = await r.Content.ReadAsStreamAsync())
                using (Stream to = File.Create(file)) await from.CopyToAsync(to);
            }
        }

        static bool Matches(string file, string wanted)
        {
            if (!File.Exists(file)) return false;
            using (var sha = SHA256.Create())
            using (Stream s = File.OpenRead(file))
                return string.Equals(BitConverter.ToString(sha.ComputeHash(s)).Replace("-", ""), wanted, StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>À appeler quand la fenêtre est fermée : l'installateur attend la fin du programme.</summary>
        public static void InstallIfReady(bool restart)
        {
            if (ReadyVersion == null) return;
            try
            {
                if (Matches(installer, hash))
                    Process.Start(new ProcessStartInfo(installer, "/silencieux" + (restart ? " /relancer" : ""))
                    { UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
            }
            catch (Exception) { } // la version actuelle reste en place
        }

        // ---------- Désinstallation (MaTele.exe --desinstaller) ----------

        public static void Uninstall()
        {
            string dir = Application.StartupPath;
            if (!File.Exists(Path.Combine(dir, Commun.Marker))) return; // copie de développement : ne rien supprimer
            if (MessageBox.Show("Désinstaller Ma Télé ?", "Ma Télé", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;

            int me = Process.GetCurrentProcess().Id;
            foreach (Process p in Process.GetProcessesByName("MaTele"))
                if (p.Id != me && string.Equals(PathOf(p), Application.ExecutablePath, StringComparison.OrdinalIgnoreCase))
                {
                    MessageBox.Show("Ferme d'abord Ma Télé, puis recommence.", "Ma Télé", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return;
                }
            bool erase = MessageBox.Show("Effacer aussi tes favoris et tes connexions ?", "Ma Télé",
                MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
            RemoveFiles(dir, erase);
        }

        static string PathOf(Process p)
        {
            try { return p.MainModule.FileName; }
            catch (Exception) { return null; } // déjà terminé, ou processus d'un autre utilisateur
        }

        static void RemoveFiles(string dir, bool eraseData)
        {
            try
            {
                File.Delete(Commun.MenuShortcut);
                File.Delete(Commun.DesktopShortcut);
                Registry.CurrentUser.DeleteSubKeyTree(Commun.UninstallKey, false);
                if (eraseData && Directory.Exists(Commun.DataDir)) Directory.Delete(Commun.DataDir, true);
            }
            catch (Exception ex)
            {
                MessageBox.Show("Certains éléments n'ont pas pu être supprimés :\n" + ex.Message, "Ma Télé");
            }
            // Un programme ne peut pas effacer son propre dossier : cmd s'en charge juste après.
            Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 3 127.0.0.1 >nul & rmdir /s /q \"" + dir + "\"")
            { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = Path.GetTempPath() });
        }
    }
}
