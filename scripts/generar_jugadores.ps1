<#
.SYNOPSIS
  Genera data/jugadores.json (solo lectura, lista blanca estricta) a partir de
  data/semana_actual.json incluyendo unicamente bloques con visible_jugadores = true.
#>
param(
  [string]$DataDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "data")
)

$ErrorActionPreference = "Stop"
$weekPath = Join-Path $DataDir "semana_actual.json"
$plantillaPath = Join-Path $DataDir "plantilla.json"
$playersPath = Join-Path $DataDir "jugadores.json"

if (-not (Test-Path $weekPath)) {
  Write-Host "ERROR: No se encuentra $weekPath" -ForegroundColor Red
  exit 1
}

$weekRaw = [System.IO.File]::ReadAllText($weekPath, [System.Text.Encoding]::UTF8)
$week = $weekRaw | ConvertFrom-Json

$plantillaNombres = New-Object System.Collections.Generic.List[string]
if (Test-Path $plantillaPath) {
  $plRaw = [System.IO.File]::ReadAllText($plantillaPath, [System.Text.Encoding]::UTF8)
  $plParsed = $plRaw | ConvertFrom-Json
  $plItems = if ($plParsed -is [System.Array]) { $plParsed } elseif ($null -ne $plParsed.jugadores) { @($plParsed.jugadores) } else { @($plParsed) }
  foreach ($p in $plItems) {
    if (-not [string]::IsNullOrWhiteSpace([string]$p.nombre)) {
      $plantillaNombres.Add([string]$p.nombre)
    }
  }
}

$sesionesOut = New-Object System.Collections.Generic.List[object]

foreach ($s in @($week.sesiones)) {
  $ejerciciosOut = New-Object System.Collections.Generic.List[object]
  $duracionTotal = 0

  foreach ($b in @($s.bloques)) {
    if ($b.visible_jugadores -ne $true) {
      continue
    }

    $descJugador = [string]$b.descripcion_jugador
    if ([string]::IsNullOrWhiteSpace($descJugador)) {
      Write-Host "ERROR: El bloque visible '$($b.id)' no tiene descripcion_jugador." -ForegroundColor Red
      exit 1
    }

    $dur = [int]$b.duracionMin
    $duracionTotal += $dur

    $item = [ordered]@{
      id                  = [string]$b.id
      nombre              = [string]$b.nombre
      duracionMin         = $dur
      espacio             = [string]$b.espacio
      descripcion_jugador = $descJugador.Trim()
    }

    if ($null -ne $b.equipos -and @($b.equipos).Count -gt 0) {
      $eqOut = New-Object System.Collections.Generic.List[object]
      foreach ($eq in @($b.equipos)) {
        $jNames = New-Object System.Collections.Generic.List[string]
        foreach ($nm in @($eq.jugadores)) {
          $jNames.Add([string]$nm)
        }
        $eqOut.Add([PSCustomObject][ordered]@{
          nombre    = [string]$eq.nombre
          color     = [string]$eq.color
          jugadores = $jNames.ToArray()
        })
      }
      $item.equipos = $eqOut.ToArray()
    }

    if ($null -ne $b.pizarra) {
      $pz = $b.pizarra
      $pzJug = New-Object System.Collections.Generic.List[object]
      foreach ($j in @($pz.jugadores)) {
        $jObj = [ordered]@{
          id       = [string]$j.id
          equipo   = [string]$j.equipo
          etiqueta = [string]$j.etiqueta
        }
        if (-not [string]::IsNullOrWhiteSpace([string]$j.nombre)) {
          $jObj.nombre = [string]$j.nombre
        }
        $pzJug.Add([PSCustomObject]$jObj)
      }
      $item.pizarra = [ordered]@{
        terreno   = [string]$pz.terreno
        colores   = $pz.colores
        zonas     = @($pz.zonas)
        material  = @($pz.material)
        jugadores = $pzJug.ToArray()
        pasos     = @($pz.pasos)
      }
    }

    $ejerciciosOut.Add([PSCustomObject]$item)
  }

  $sesionesOut.Add([PSCustomObject][ordered]@{
    id               = [string]$s.id
    dia              = [string]$s.dia
    fecha            = [string]$s.fecha
    duracionTotalMin = $duracionTotal
    ejercicios       = $ejerciciosOut.ToArray()
  })
}

$outObj = [ordered]@{
  microcicloId     = [string]$week.microcicloId
  club             = "Aranda Riber Infantil C"
  plantillaNombres = $plantillaNombres.ToArray()
  sesiones         = $sesionesOut.ToArray()
}

# En PowerShell 5.1, -Compress evita los ~150 KB de indentacion en coordenadas [x,y]
# y mantiene jugadores.json muy ligero para abrirlo desde WhatsApp con datos moviles.
$jsonOut = $outObj | ConvertTo-Json -Depth 16 -Compress

# Comprobacion defensiva de que sesiones y ejercicios siguen siendo arrays JSON reales
$check = $jsonOut | ConvertFrom-Json
if ($null -eq $check.sesiones) {
  Write-Host "ERROR: jugadores.json no contiene sesiones." -ForegroundColor Red
  exit 1
}

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($playersPath, $jsonOut + "`n", $utf8NoBom)

$totalEj = 0
foreach ($sx in @($check.sesiones)) { $totalEj += @($sx.ejercicios).Count }
Write-Host "  [OK] jugadores.json generado ($($outObj.microcicloId), $($sesionesOut.Count) sesiones, $totalEj ejercicio(s) visibles)." -ForegroundColor Green
exit 0
