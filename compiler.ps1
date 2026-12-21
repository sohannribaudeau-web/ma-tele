# Compile « Ma Tele » avec le compilateur C# deja present dans Windows.
#   .\compiler.ps1                 -> app\MaTele.exe
#   .\compiler.ps1 -Installateur   -> dist\ma_tele_installer.exe en plus
param([switch]$Installateur)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$app = Join-Path $root 'app'
$build = Join-Path $root 'build'
$csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$options = '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', "/win32icon:$root\src\icone.ico", "/win32manifest:$root\src\app.manifest"
New-Item -ItemType Directory -Force $build | Out-Null

# Version et depot GitHub (pour les mises a jour)
$version = (Get-Content "$root\version.txt" -TotalCount 1).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw "version.txt doit contenir une version comme 1.2.0" }
$depot = $env:GITHUB_REPOSITORY
if (-not $depot -and (Test-Path "$root\depot.txt")) { $depot = (Get-Content "$root\depot.txt" -TotalCount 1).Trim() }
$api = ''; $prefixe = ''; $editeur = ''
if ($depot) {
    if ($depot -notmatch '^[\w.-]+/[\w.-]+$') { throw "Depot GitHub invalide : $depot" }
    $api = "https://api.github.com/repos/$depot/releases/latest"
    $prefixe = "https://github.com/$depot/releases/download/"
    $editeur = $depot.Split('/')[0]
}
if ($env:MATELE_TEST_SERVEUR) { $api = "$env:MATELE_TEST_SERVEUR/latest"; $prefixe = "$env:MATELE_TEST_SERVEUR/" }
@"
[assembly: System.Reflection.AssemblyVersion("$version.0")]
[assembly: System.Reflection.AssemblyFileVersion("$version.0")]
[assembly: System.Reflection.AssemblyInformationalVersion("$version")]
[assembly: System.Reflection.AssemblyCompany("$editeur")]
[assembly: System.Reflection.AssemblyCopyright("$(if ($depot) { "https://github.com/$depot" })")]
namespace MaTele
{
    static class Infos
    {
        public static readonly string Version = "$version";
        public static readonly string Editeur = "$editeur";
        public static readonly string ApiUrl = "$api";
        public static readonly string DownloadPrefix = "$prefixe";
    }
}
"@ | Set-Content "$build\Infos.cs" -Encoding UTF8

& $csc @options "/out:$build\MaTele.exe" `
    "/r:$app\Microsoft.Web.WebView2.Core.dll" "/r:$app\Microsoft.Web.WebView2.WinForms.dll" `
    /r:System.Net.Http.dll /r:System.Web.Extensions.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
    "$root\src\Program.cs" "$root\src\MiseAJour.cs" "$root\src\Commun.cs" "$build\Infos.cs"
if ($LASTEXITCODE -ne 0) { throw 'La compilation a echoue.' }
try { Copy-Item "$build\MaTele.exe" "$app\MaTele.exe" -Force; "OK : app\MaTele.exe ($version)" }
catch { Write-Warning 'Ma Tele est ouverte : app\MaTele.exe n''a pas ete remplace. Ferme-la puis relance ce script.' }

if ($Installateur) {
    $dist = Join-Path $root 'dist'; $paquet = Join-Path $build 'paquet'
    New-Item -ItemType Directory -Force $dist | Out-Null
    if (Test-Path $paquet) { Remove-Item $paquet -Recurse -Force }
    Copy-Item $app $paquet -Recurse
    Copy-Item "$build\MaTele.exe" "$paquet\MaTele.exe" -Force
    if (Test-Path "$build\app.zip") { Remove-Item "$build\app.zip" }
    Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
    # Noms avec « / » : ceux de Windows PowerShell utilisent « \ », non standard.
    $zip = [IO.Compression.ZipFile]::Open("$build\app.zip", 'Create')
    foreach ($f in Get-ChildItem $paquet -Recurse -File) {
        $nom = $f.FullName.Substring($paquet.Length + 1).Replace('\', '/')
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $nom, 'Optimal')
    }
    $zip.Dispose()
    & $csc @options "/out:$dist\ma_tele_installer.exe" "/res:$build\app.zip,app.zip" `
        /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll `
        "$root\src\Installateur.cs" "$root\src\Commun.cs" "$build\Infos.cs"
    if ($LASTEXITCODE -ne 0) { throw 'La compilation de l''installateur a echoue.' }
    "OK : dist\ma_tele_installer.exe ($([math]::Round((Get-Item "$dist\ma_tele_installer.exe").Length / 1MB, 1)) Mo)"
    if (-not $api) { Write-Warning 'Pas de depot.txt : cet installateur ne recevra pas de mises a jour.' }
}
