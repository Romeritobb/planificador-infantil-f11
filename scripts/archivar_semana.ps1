<#
.SYNOPSIS
  Archiva el resumen de data/semana_actual.json dentro de data/historial.json
  evitando duplicados (por microcicloId + fecha) y guardando en UTF-8 sin BOM.
#>
param(
  [string]$DataDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "data")
)

$ErrorActionPreference = "Stop"
$weekPath = Join-Path $DataDir "semana_actual.json"
$histPath = Join-Path $DataDir "historial.json"

if (-not (Test-Path $weekPath)) {
  Write-Host "ERROR: No se encuentra $weekPath" -ForegroundColor Red
  exit 1
}

$weekRaw = [System.IO.File]::ReadAllText($weekPath, [System.Text.Encoding]::UTF8)
$week = $weekRaw | ConvertFrom-Json

if (Test-Path $histPath) {
  $histRaw = [System.IO.File]::ReadAllText($histPath, [System.Text.Encoding]::UTF8)
  $hist = $histRaw | ConvertFrom-Json
} else {
  $hist = [PSCustomObject]@{ sesiones = @() }
}

$existingKeys = New-Object System.Collections.Generic.HashSet[string]
$existingList = New-Object System.Collections.Generic.List[object]

foreach ($item in $hist.sesiones) {
  $key = "$($item.microcicloId)|$($item.fecha)|$($item.dia)"
  [void]$existingKeys.Add($key)
  $existingList.Add($item)
}

$addedList = New-Object System.Collections.Generic.List[object]
$skipped = 0

foreach ($s in $week.sesiones) {
  $key = "$($week.microcicloId)|$($s.fecha)|$($s.dia)"
  if ($existingKeys.Contains($key)) {
    $skipped++
    continue
  }

  $tareas = New-Object System.Collections.Generic.List[object]
  foreach ($b in $s.bloques) {
    $tareas.Add([PSCustomObject]@{
      nombre          = [string]$b.nombre
      objetivoTactico = [string]$b.objetivoTactico
      tipo            = [string]$b.tipo
      espacio         = [string]$b.espacio
      duracionMin     = [int]$b.duracionMin
    })
  }

  $addedList.Add([PSCustomObject]@{
    microcicloId = [string]$week.microcicloId
    fecha        = [string]$s.fecha
    dia          = [string]$s.dia
    objetivoDia  = [string]$s.objetivoDia
    tareas       = $tareas
  })
  [void]$existingKeys.Add($key)
}

if ($addedList.Count -eq 0) {
  Write-Host "Nada que archivar: las sesiones de $($week.microcicloId) ya están en historial.json ($skipped omitidas)." -ForegroundColor Yellow
  exit 0
}

# Nuevas primero para que las más recientes salgan arriba
$combined = New-Object System.Collections.Generic.List[object]
for ($i = $addedList.Count - 1; $i -ge 0; $i--) {
  $combined.Add($addedList[$i])
}
foreach ($old in $existingList) {
  $combined.Add($old)
}

$outObj = [PSCustomObject]@{ sesiones = $combined }
$jsonOut = $outObj | ConvertTo-Json -Depth 10
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($histPath, $jsonOut + "`n", $utf8NoBom)

Write-Host "Archivadas $($addedList.Count) sesión(es) de $($week.microcicloId) en historial.json (omitidas: $skipped)." -ForegroundColor Green
exit 0
