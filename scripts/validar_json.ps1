<#
.SYNOPSIS
  Valida sintaxis, estructura, coherencia de plantilla y privacidad de
  data/plantilla.json, data/semana_actual.json, data/jugadores.json y data/historial.json.
#>
param(
  [string]$DataDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "data")
)

$ErrorActionPreference = "Stop"
$errors = New-Object System.Collections.Generic.List[string]

function Read-JsonUtf8([string]$Path) {
  if (-not (Test-Path $Path)) {
    throw "No existe el archivo: $Path"
  }
  $raw = [System.IO.File]::ReadAllText($Path, [System.Text.Encoding]::UTF8)
  return $raw
}

function Test-Coord($coord, [string]$context) {
  if ($null -eq $coord -or $coord.Count -ne 2) {
    $errors.Add("${context}: se esperaba [x, y].")
    return
  }
  $cx = [double]$coord[0]
  $cy = [double]$coord[1]
  if ($cx -lt 0 -or $cx -gt 100 -or $cy -lt 0 -or $cy -gt 100) {
    $errors.Add("${context}: coordenada fuera de rango 0..100 ($cx, $cy).")
  }
}

$privacyProps = @("apellido", "apellidos", "nivel", "valoracion", "rating", "puntuacion", "calidad", "nota")
$privacyWords = @("empezando", "principiante")
function Test-PrivacyRecursive($node, [string]$context) {
  if ($null -eq $node) { return }
  if ($node -is [System.Management.Automation.PSCustomObject]) {
    foreach ($prop in $node.PSObject.Properties) {
      $lower = $prop.Name.ToLowerInvariant()
      if ($privacyProps -contains $lower) {
        $errors.Add("${context}: propiedad prohibida por privacidad '$($prop.Name)'.")
      }
      Test-PrivacyRecursive $prop.Value "${context}.$($prop.Name)"
    }
  } elseif ($node -is [string]) {
    $low = $node.ToLowerInvariant()
    foreach ($w in $privacyWords) {
      if ($low.Contains($w)) {
        $errors.Add("${context}: contiene texto sensible de nivel ('$w').")
      }
    }
  } elseif ($node -is [System.Collections.IEnumerable]) {
    $i = 0
    foreach ($el in $node) {
      Test-PrivacyRecursive $el "${context}[$i]"
      $i++
    }
  }
}

Write-Host "Validando JSON en: $DataDir" -ForegroundColor Cyan

# 0. plantilla.json (array raiz)
$validPos = @("POR", "DFC", "LAT", "MED", "DEL", "POL")
$validLineas = @("POR", "DEF", "MED", "ATA", "POL")
$squadNames = New-Object System.Collections.Generic.HashSet[string]
$plantillaPath = Join-Path $DataDir "plantilla.json"
try {
  $plRaw = Read-JsonUtf8 $plantillaPath
  $plParsed = $plRaw | ConvertFrom-Json
  Test-PrivacyRecursive $plParsed "plantilla.json"
  $plItems = if ($plParsed -is [System.Array]) { $plParsed } elseif ($null -ne $plParsed.jugadores) { @($plParsed.jugadores) } else { @($plParsed) }
  if ($plItems.Count -eq 0) {
    $errors.Add("plantilla.json: lista de jugadores vacía.")
  } else {
    $seenIds = New-Object System.Collections.Generic.HashSet[string]
    $porCount = 0
    foreach ($j in $plItems) {
      if ([string]::IsNullOrWhiteSpace($j.id) -or [string]::IsNullOrWhiteSpace($j.nombre)) {
        $errors.Add("plantilla.json: jugador sin id o nombre.")
        continue
      }
      if (-not $seenIds.Add([string]$j.id)) {
        $errors.Add("plantilla.json: id duplicado '$($j.id)'.")
      }
      if (-not $squadNames.Add([string]$j.nombre)) {
        $errors.Add("plantilla.json: nombre duplicado '$($j.nombre)'.")
      }
      if ($validPos -notcontains [string]$j.pos) {
        $errors.Add("plantilla.json [$($j.nombre)]: pos inválida '$($j.pos)'.")
      }
      if ($validLineas -notcontains [string]$j.linea) {
        $errors.Add("plantilla.json [$($j.nombre)]: linea inválida '$($j.linea)'.")
      }
      if ([string]$j.linea -eq "POR") { $porCount++ }
    }
    Write-Host "  [OK] plantilla.json leído ($($plItems.Count) jugadores, $porCount POR)." -ForegroundColor Green
  }
} catch {
  $errors.Add("plantilla.json: $($_.Exception.Message)")
}

$hiddenIds = New-Object System.Collections.Generic.HashSet[string]
$visibleCountByDay = @{}

# 1. semana_actual.json
$weekPath = Join-Path $DataDir "semana_actual.json"
try {
  $week = (Read-JsonUtf8 $weekPath) | ConvertFrom-Json
  Test-PrivacyRecursive $week "semana_actual.json"
  if ([string]::IsNullOrWhiteSpace($week.microcicloId)) {
    $errors.Add("semana_actual.json: falta microcicloId.")
  }
  if ($null -eq $week.sesiones -or @($week.sesiones).Count -eq 0) {
    $errors.Add("semana_actual.json: sesiones está vacío.")
  } else {
    foreach ($s in @($week.sesiones)) {
      $visibleCountByDay[[string]$s.id] = 0
      if ($null -eq $s.bloques -or @($s.bloques).Count -eq 0) {
        $errors.Add("semana_actual.json [$($s.dia)]: no tiene bloques.")
        continue
      }
      foreach ($b in @($s.bloques)) {
        if ([string]::IsNullOrWhiteSpace($b.id) -or [string]::IsNullOrWhiteSpace($b.nombre)) {
          $errors.Add("semana_actual.json [$($s.dia)]: bloque sin id o nombre.")
        }

        $propVis = $b.PSObject.Properties["visible_jugadores"]
        if ($null -eq $propVis -or -not ($propVis.Value -is [bool])) {
          $errors.Add("[$($b.id)] falta visible_jugadores booleano (true/false).")
        } elseif ($propVis.Value -eq $true) {
          $visibleCountByDay[[string]$s.id]++
          if ([string]::IsNullOrWhiteSpace([string]$b.descripcion_jugador)) {
            $errors.Add("[$($b.id)] visible_jugadores=true requiere descripcion_jugador.")
          }
        } else {
          [void]$hiddenIds.Add([string]$b.id)
        }

        if ($null -ne $b.equipos -and $squadNames.Count -gt 0) {
          foreach ($eq in @($b.equipos)) {
            foreach ($nm in @($eq.jugadores)) {
              if (-not $squadNames.Contains([string]$nm)) {
                $errors.Add("[$($b.id)] equipo '$($eq.nombre)': jugador '$nm' no existe en plantilla.json.")
              }
            }
          }
        }

        if ($null -ne $b.pizarra) {
          $pz = $b.pizarra
          if ($null -eq $pz.jugadores -or @($pz.jugadores).Count -eq 0) {
            $errors.Add("[$($b.id)] pizarra.jugadores vacío.")
          } elseif ($squadNames.Count -gt 0) {
            foreach ($pj in @($pz.jugadores)) {
              if ([string]$pj.etiqueta -eq "POL") {
                $errors.Add("[$($b.id)] pizarra.jugadores '$($pj.id)': etiqueta no puede ser 'POL'; usa su posición real en el ejercicio (DFC, LAT, MED, DEL, etc.).")
              }
              if (-not [string]::IsNullOrWhiteSpace([string]$pj.nombre) -and -not $squadNames.Contains([string]$pj.nombre)) {
                $errors.Add("[$($b.id)] pizarra.jugadores '$($pj.id)': nombre '$($pj.nombre)' no existe en plantilla.json.")
              }
            }
          }
          if ($null -ne $b.equipos -and $null -ne $pz.jugadores) {
            $boardNames = New-Object System.Collections.Generic.HashSet[string]
            foreach ($pj in @($pz.jugadores)) {
              if (-not [string]::IsNullOrWhiteSpace([string]$pj.nombre)) {
                [void]$boardNames.Add([string]$pj.nombre)
              }
            }
            foreach ($eq in @($b.equipos)) {
              foreach ($nm in @($eq.jugadores)) {
                if (-not $boardNames.Contains([string]$nm)) {
                  $errors.Add("[$($b.id)] jugador '$nm' en equipos ('$($eq.nombre)') no aparece en pizarra.jugadores.")
                }
              }
            }
          }
          if ($null -eq $pz.pasos -or @($pz.pasos).Count -eq 0) {
            $errors.Add("[$($b.id)] pizarra.pasos vacío.")
          } else {
            $idx = 0
            foreach ($p in @($pz.pasos)) {
              $idx++
              $ctx = "[$($b.id)] paso $idx"
              if ($null -ne $p.balon) {
                Test-Coord $p.balon "$ctx balon"
              }
              $stepPlayerIds = New-Object System.Collections.Generic.HashSet[string]
              if ($null -ne $p.posiciones) {
                foreach ($prop in $p.posiciones.PSObject.Properties) {
                  [void]$stepPlayerIds.Add([string]$prop.Name)
                  Test-Coord $prop.Value "$ctx jugador $($prop.Name)"
                }
              }
              if ($null -ne $pz.jugadores) {
                foreach ($pj in @($pz.jugadores)) {
                  if (-not $stepPlayerIds.Contains([string]$pj.id)) {
                    $errors.Add("${ctx}: falta coordenada para pizarra.jugadores '$($pj.id)' ($($pj.nombre)).")
                  }
                }
              }
              if ($null -ne $p.flechas) {
                foreach ($f in @($p.flechas)) {
                  Test-Coord $f.desde "$ctx flecha.desde"
                  Test-Coord $f.hasta "$ctx flecha.hasta"
                }
              }
            }
          }
        }
      }
    }
  }
  Write-Host "  [OK] semana_actual.json leído ($($week.microcicloId), $(@($week.sesiones).Count) sesiones)." -ForegroundColor Green
} catch {
  $errors.Add("semana_actual.json: $($_.Exception.Message)")
}

# 2. jugadores.json
$playersPath = Join-Path $DataDir "jugadores.json"
$forbiddenRoot = @("objetivoSemanal", "cargaSemanal", "plantillaBase")
$forbiddenSession = @("objetivoDia", "cargaEstimada", "bloques")
$forbiddenTask = @("consignas", "descripcion", "timer", "repartoJugadores", "objetivoTactico", "visible_jugadores")

try {
  $pl = (Read-JsonUtf8 $playersPath) | ConvertFrom-Json
  Test-PrivacyRecursive $pl "jugadores.json"
  foreach ($f in $forbiddenRoot) {
    if ($null -ne $pl.PSObject.Properties[$f]) {
      $errors.Add("jugadores.json: contiene campo prohibido '$f' en raíz.")
    }
  }
  if ($null -ne $pl.plantillaNombres -and $squadNames.Count -gt 0) {
    foreach ($nm in @($pl.plantillaNombres)) {
      if (-not $squadNames.Contains([string]$nm)) {
        $errors.Add("jugadores.json plantillaNombres: '$nm' no existe en plantilla.json.")
      }
    }
  }
  if ($null -eq $pl.sesiones) {
    $errors.Add("jugadores.json: falta el array sesiones.")
  } else {
    foreach ($ps in @($pl.sesiones)) {
      foreach ($f in $forbiddenSession) {
        if ($null -ne $ps.PSObject.Properties[$f]) {
          $errors.Add("jugadores.json [$($ps.id)]: contiene campo prohibido '$f'.")
        }
      }
      $ejList = @($ps.ejercicios)
      $expected = $visibleCountByDay[[string]$ps.id]
      if ($null -ne $expected -and $ejList.Count -ne $expected) {
        $errors.Add("jugadores.json [$($ps.id)]: tiene $($ejList.Count) ejercicio(s) pero semana_actual.json tiene $expected visible(s). Ejecuta scripts/generar_jugadores.ps1.")
      }
      foreach ($ej in $ejList) {
        if ($hiddenIds.Contains([string]$ej.id)) {
          $errors.Add("jugadores.json [$($ps.id)]: incluye bloque oculto '$($ej.id)'.")
        }
        foreach ($f in $forbiddenTask) {
          if ($null -ne $ej.PSObject.Properties[$f]) {
            $errors.Add("jugadores.json [$($ej.id)]: contiene campo prohibido '$f'.")
          }
        }
        if ($null -ne $ej.pizarra -and $null -ne $ej.pizarra.jugadores) {
          foreach ($pj in @($ej.pizarra.jugadores)) {
            if ([string]$pj.etiqueta -eq "POL") {
              $errors.Add("jugadores.json [$($ej.id)] pizarra.jugadores '$($pj.id)': etiqueta no puede ser 'POL'; usa la posición real del ejercicio.")
            }
          }
        }
      }
    }
  }
  Write-Host "  [OK] jugadores.json validado ($(@($pl.sesiones).Count) sesiones, sin datos internos ni privacidad)." -ForegroundColor Green
} catch {
  $errors.Add("jugadores.json: $($_.Exception.Message)")
}

# 3. historial.json
$histPath = Join-Path $DataDir "historial.json"
try {
  $hist = (Read-JsonUtf8 $histPath) | ConvertFrom-Json
  if ($null -eq $hist.sesiones) {
    $errors.Add("historial.json: falta el array sesiones.")
  } else {
    Write-Host "  [OK] historial.json leído ($(@($hist.sesiones).Count) sesiones archivadas)." -ForegroundColor Green
  }
} catch {
  $errors.Add("historial.json: $($_.Exception.Message)")
}

if ($errors.Count -gt 0) {
  Write-Host ""
  Write-Host "ERRORES DE VALIDACIÓN:" -ForegroundColor Red
  foreach ($e in $errors) {
    Write-Host "  - $e" -ForegroundColor Red
  }
  exit 1
}

Write-Host "Validación completada sin errores." -ForegroundColor Green
exit 0
