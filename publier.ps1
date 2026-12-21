# Envoie une mise a jour a tout le monde.
#   .\publier.ps1 1.1.0 "Ajout de l'onglet Sport"
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
    [string]$Message = "Version $Version"
)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw "Git n'est pas installe." }

$fichier = Join-Path $PSScriptRoot 'version.txt'
$actuelle = (Get-Content $fichier -TotalCount 1).Trim()
if ([version]$Version -le [version]$actuelle) { throw "La version doit etre plus grande que $actuelle." }

# On verifie que ca compile avant d'envoyer quoi que ce soit.
Set-Content $fichier $Version -Encoding ascii
try { & "$PSScriptRoot\compiler.ps1" -Installateur }
catch { Set-Content $fichier $actuelle -Encoding ascii; throw }

git add -A; if ($LASTEXITCODE) { throw 'git add a echoue.' }
git commit -m $Message; if ($LASTEXITCODE) { throw 'git commit a echoue.' }
git push; if ($LASTEXITCODE) { throw 'git push a echoue : verifie ta connexion a GitHub, puis tape "git push".' }
"Envoye ! GitHub fabrique la version $Version (quelques minutes), puis chacun la recevra."
