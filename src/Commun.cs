using System;
using System.IO;
using System.Reflection;
using System.Runtime.Versioning;

[assembly: AssemblyProduct("Ma Télé")]
[assembly: AssemblyDescription("Toutes tes plateformes de streaming dans une application Windows légère.")]
[assembly: TargetFramework(".NETFramework,Version=v4.8")]

namespace MaTele
{
    /// <summary>Emplacements partagés par l'application et son installateur.</summary>
    static class Commun
    {
        public const string UninstallKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MaTele";
        public const string Marker = "installe.txt"; // présent seulement dans une copie installée

        static string Folder(Environment.SpecialFolder f) { return Environment.GetFolderPath(f); }

        public static string InstallDir { get { return Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "Programs", "MaTele"); } }
        public static string MenuShortcut { get { return Path.Combine(Folder(Environment.SpecialFolder.Programs), "Ma Télé.lnk"); } }
        public static string DesktopShortcut { get { return Path.Combine(Folder(Environment.SpecialFolder.DesktopDirectory), "Ma Télé.lnk"); } }

        /// <summary>Profil (connexions, favoris). MATELE_DATA permet d'en utiliser un autre pour les tests.</summary>
        public static string DataDir
        {
            get
            {
                string test = Environment.GetEnvironmentVariable("MATELE_DATA");
                return string.IsNullOrEmpty(test)
                    ? Path.Combine(Folder(Environment.SpecialFolder.LocalApplicationData), "MaTele") : test;
            }
        }
    }
}
