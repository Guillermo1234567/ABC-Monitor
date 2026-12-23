[CmdletBinding(DefaultParameterSetName = 'DEV')]
param(
    [string]$Cliente = 'mysql',
    [string]$Usuario = 'root',
    [Parameter(Mandatory, ParameterSetName = 'Prueba')]
    [ValidatePattern('^abc_restore_[0-9a-f]{32}$')]
    [string]$TuberiaDePrueba
)

$ErrorActionPreference = 'Stop'
$migraciones = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'migrations') -File -Filter '*.sql' |
    Sort-Object Name)
if ($migraciones.Count -eq 0 -or $migraciones.Name -notcontains '001_procedencia_monitoreo.sql') {
    throw 'Faltan las migraciones del proyecto.'
}
foreach ($migracion in $migraciones) {
    if ($migracion.Name -notmatch '^\d{3}_[A-Za-z0-9_]+\.sql$') {
        throw "Nombre de migración inválido: $($migracion.Name)"
    }
}

$conectar = if ($TuberiaDePrueba) {
    @('--protocol=PIPE', "--socket=$TuberiaDePrueba", '--skip-password')
} else {
    @('--protocol=TCP', '--host=127.0.0.1', '--port=3306', '--password')
}

$esquema = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'abc_monitor.sql') -Raw -Encoding UTF8
$finSemilla = [regex]::Match($esquema, '(?m)^COMMIT;[ \t]*(?=\r?$)')
if (!$finSemilla.Success) { throw 'No se encontró el final de la carga inicial.' }
$instrucciones = @(
    'CREATE DATABASE abc_monitor CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;'
    $esquema.Substring(0, $finSemilla.Index + $finSemilla.Length)
)
$instrucciones += $migraciones | ForEach-Object { Get-Content -LiteralPath $_.FullName -Raw -Encoding UTF8 }
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$instrucciones -join "`n" | & $Cliente --no-defaults @conectar "--user=$Usuario" --default-character-set=utf8mb4 --batch | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw 'La instalación se detuvo. El script solo se usa sobre un servidor sin el esquema abc_monitor.'
}
Write-Output "Instalación DEV completada. Migraciones: $($migraciones.Name -join ', ')"
