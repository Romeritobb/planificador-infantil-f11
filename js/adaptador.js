/* ==========================================================================
   SessionAdapter · Adaptador Inteligente Offline (solo entrenador)
   - 100% JavaScript puro local, determinista y sin cobertura.
   - Compara asistentes reales vs previstos en semana_actual.json (POR + JUG)
     para adaptar formato, porterías y espacio manteniendo el objetivo táctico.
   ========================================================================== */

(function () {
  'use strict';

  const VALID_FORMATS = ['subgrupos', '2_equipos', '3_equipos', 'abp', 'sin_balon'];

  function normalizeText(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();
  }

  function buildPlayersByName(allPlayers) {
    const map = new Map();
    for (const p of (allPlayers || [])) {
      if (p && p.nombre) {
        map.set(normalizeText(p.nombre), p);
      }
    }
    return map;
  }

  function isGoalkeeperByName(name, playersByName) {
    const p = playersByName.get(normalizeText(name));
    return Boolean(p && p.linea === 'POR');
  }

  function collectBlockPlayerNames(block) {
    const names = new Set();
    if (Array.isArray(block?.equipos)) {
      for (const eq of block.equipos) {
        for (const nm of (eq.jugadores || [])) {
          if (nm) names.add(String(nm));
        }
      }
    }
    if (block?.pizarra && Array.isArray(block.pizarra.jugadores)) {
      for (const j of block.pizarra.jugadores) {
        if (j && j.nombre) names.add(String(j.nombre));
      }
    }
    return names;
  }

  function getBlockPlannedCounts(block, playersByName) {
    const jp = block?.jugadores_previstos;
    if (jp && typeof jp.por === 'number' && typeof jp.jug === 'number') {
      return { por: jp.por, jug: jp.jug, total: jp.por + jp.jug };
    }

    const names = collectBlockPlayerNames(block);
    let por = 0;
    let jug = 0;
    for (const nm of names) {
      if (isGoalkeeperByName(nm, playersByName)) por += 1;
      else jug += 1;
    }

    // Fallback si la tarea no tiene equipos/fichas explícitas (ej. pizarra inicial)
    if (por === 0 && jug === 0 && block?.pizarra && Array.isArray(block.pizarra.jugadores)) {
      for (const j of block.pizarra.jugadores) {
        if (j.equipo === 'P') por += 1;
        else jug += 1;
      }
    }
    return { por, jug, total: por + jug };
  }

  function getSessionPlannedCounts(session, playersByName) {
    const names = new Set();
    let maxJp = null;
    for (const b of (session?.bloques || [])) {
      const jp = b?.jugadores_previstos;
      if (jp && typeof jp.por === 'number' && typeof jp.jug === 'number') {
        if (!maxJp || (jp.por + jp.jug) > (maxJp.por + maxJp.jug)) {
          maxJp = { por: jp.por, jug: jp.jug, total: jp.por + jp.jug };
        }
      }
      for (const nm of collectBlockPlayerNames(b)) names.add(nm);
    }

    if (names.size === 0 && maxJp) return maxJp;

    let por = 0;
    let jug = 0;
    for (const nm of names) {
      if (isGoalkeeperByName(nm, playersByName)) por += 1;
      else jug += 1;
    }
    if (maxJp && maxJp.total > (por + jug)) return maxJp;
    return { por, jug, total: por + jug };
  }

  function detectBlockFormat(block) {
    const raw = String(block?.formato_base || '').trim().toLowerCase();
    if (VALID_FORMATS.includes(raw)) return raw;

    const blob = normalizeText(`${block?.tipo || ''} ${block?.nombre || ''} ${block?.descripcion || ''}`);
    const hasBoard = Boolean(block?.pizarra && Array.isArray(block.pizarra.jugadores) && block.pizarra.jugadores.length > 0);
    const isAbp = /\b(abp|corner|corners|balon parado|falta lateral|saque de esquina)\b/.test(blob);

    if (isAbp) return 'abp';
    if (!hasBoard || /\b(pizarra inicial|charla|feedback|vuelta a la calma)\b/.test(blob)) {
      return 'sin_balon';
    }
    if (/\b(oleada|oleadas|3 grupos|3 equipos|tres grupos|tres equipos)\b/.test(blob)) {
      return '3_equipos';
    }
    if (/\b(doble rondo|subgrupo|subgrupos|grupos de|4 carriles|rueda de pase|rondo)\b/.test(blob) && !/\b6v6\b/.test(blob)) {
      return 'subgrupos';
    }
    return '2_equipos';
  }

  function hasTwoLargeGoals(block) {
    const pz = block?.pizarra;
    if (!pz) return false;
    if (pz.terreno === 'campo_completo') return true;
    const extraGoals = (pz.material || []).filter((m) => m && m.tipo === 'porteria').length;
    if (extraGoals >= 1 && pz.terreno === 'medio_campo_f11') return true;
    if (extraGoals >= 2) return true;
    const gkSlots = (pz.jugadores || []).filter((j) => j && j.equipo === 'P').length;
    return gkSlots >= 2;
  }

  function blockUsesGoalkeepers(block, plannedBlock) {
    if (plannedBlock.por > 0) return true;
    const pz = block?.pizarra;
    if (!pz) return false;
    return (pz.jugadores || []).some((j) => j && j.equipo === 'P');
  }

  function formatLabelForTwoTeams(jug, por, usesGk) {
    const n = Math.floor(jug / 2);
    const gkTxt = usesGk && por > 0 ? (por >= 2 ? ' (con 2 POR)' : ' (1 POR)') : '';
    if (jug % 2 === 0) {
      return {
        label: `${n}vs${n}${gkTxt}`,
        tacticalNote: '',
        suggested: { teamCount: 2, comodinesCount: 0 }
      };
    }
    return {
      label: `${n}vs${n} + 1 comodín${gkTxt}`,
      tacticalNote: 'Usa el comodín por dentro para dar superioridad al mediocentro o libre según el objetivo.',
      suggested: { teamCount: 2, comodinesCount: 1 }
    };
  }

  function adaptBlock(block, presentCounts, sessionPlanned, playersByName) {
    const formato = detectBlockFormat(block);
    if (formato === 'sin_balon') {
      return {
        isPractical: false,
        formato,
        formatLabel: '',
        tacticalNote: '',
        gkNote: '',
        boardNotice: '',
        spaceNote: '',
        suggested: null
      };
    }

    const plannedBlock = getBlockPlannedCounts(block, playersByName);
    const por = presentCounts.por;
    const jug = presentCounts.jug;
    const usesGk = blockUsesGoalkeepers(block, plannedBlock);

    let formatLabel = '';
    let tacticalNote = '';
    let suggested = { teamCount: 2, comodinesCount: 0 };

    if (formato === '2_equipos') {
      const res = formatLabelForTwoTeams(jug, por, usesGk);
      formatLabel = res.label;
      tacticalNote = res.tacticalNote;
      suggested = res.suggested;
    } else if (formato === '3_equipos') {
      if (jug < 10) {
        const res = formatLabelForTwoTeams(jug, por, usesGk);
        formatLabel = `${res.label} (reconvertido de 3 eq.)`;
        tacticalNote = 'Menos de 10 jugadores de campo: reconvertido a 2 equipos para evitar grupos de menos de 3.';
        suggested = res.suggested;
      } else {
        const n = Math.floor(jug / 3);
        const rem = jug % 3;
        if (rem === 0) {
          formatLabel = `${n}vs${n} + ${n} (3 equipos)`;
          tacticalNote = '3 equipos exactos para rotar con ritmo alto.';
          suggested = { teamCount: 3, comodinesCount: 0 };
        } else if (rem === 1) {
          formatLabel = `${n}vs${n} + ${n} + 1 comodín`;
          tacticalNote = '1 comodín interior/pivote para dar superioridad y facilitar el giro.';
          suggested = { teamCount: 3, comodinesCount: 1 };
        } else {
          formatLabel = `${n}vs${n} + ${n} + 2 comodines exteriores`;
          tacticalNote = '2 comodines en bandas para reforzar amplitud y giro de juego (rotar cada 4–5 min).';
          suggested = { teamCount: 3, comodinesCount: 2 };
        }
      }
    } else if (formato === 'subgrupos') {
      if (jug < 11) {
        formatLabel = `1 grupo único (${jug} JUG)`;
        tacticalNote = 'Con menos de 11 jugadores de campo, mejor un único grupo para mantener la densidad y el ritmo.';
        suggested = { teamCount: 2, comodinesCount: jug % 2 };
      } else {
        const g1 = Math.ceil(jug / 2);
        const g2 = Math.floor(jug / 2);
        formatLabel = `2 subgrupos (${g1} y ${g2} JUG)`;
        tacticalNote = g1 !== g2
          ? 'Ajusta el subgrupo impar con 1 relevo corto o 1 comodín.'
          : '2 subgrupos parejos para evitar filas.';
        suggested = { teamCount: 2, comodinesCount: 0 };
      }
    } else if (formato === 'abp') {
      const def = Math.ceil(jug / 2);
      const ata = Math.floor(jug / 2);
      const porTxt = por > 0 ? '+POR' : '';
      formatLabel = `ABP: ${def}${porTxt} defensores vs ${ata} atacantes`;
      tacticalNote = 'Prioriza cubrir zona central y marcas principales antes de dejar jugador de salida.';
      suggested = { teamCount: 2, comodinesCount: 0 };
    }

    // Adaptación automática de porteros
    let gkNote = '';
    let boardNotice = '';
    if (usesGk) {
      if (por === 1 && (plannedBlock.por >= 2 || hasTwoLargeGoals(block))) {
        gkNote = '1 POR: 1 portería grande (con el portero disponible) vs. 2 miniporterías abiertas en bandas o línea de marca en medio campo, cambiando de lado a mitad de bloque.';
        boardNotice = '1 POR · Portería opuesta -> 2 miniporterías';
      } else if (por === 0) {
        gkNote = '0 POR: convierte porterías grandes en miniporterías o zonas de recepción/conducción controlada (evita poner a un jugador de campo bajo palos todo el bloque).';
        boardNotice = '0 POR · Porterías -> miniporterías / zona controlada';
      }
    }

    // Ajuste de espacio si faltan 3 o más jugadores
    const missing = Math.max(sessionPlanned.total - (por + jug), plannedBlock.total - (por + jug));
    const spaceNote = missing >= 3
      ? `Faltan ${missing} jugadores respecto a lo planificado: reduce dimensiones ~15–20% en anchura o profundidad para mantener densidad de acciones y carga física.`
      : '';

    return {
      isPractical: true,
      formato,
      formatLabel,
      tacticalNote,
      gkNote,
      boardNotice,
      spaceNote,
      suggested
    };
  }

  function pickPrimarySuggestion(session, blocksById) {
    const bloques = Array.isArray(session?.bloques) ? session.bloques : [];
    const practical = bloques.filter((b) => blocksById.get(b.id)?.isPractical);
    if (practical.length === 0) return null;

    const main = practical.find((b) => /oleada|principal|condicionado/i.test(`${b.tipo || ''} ${b.nombre || ''}`))
      || practical.reduce((best, cur) => ((Number(cur.duracionMin) || 0) > (Number(best.duracionMin) || 0) ? cur : best), practical[0]);
    const info = blocksById.get(main.id);
    if (!info || !info.suggested) return null;
    return {
      blockId: main.id,
      blockName: main.nombre || 'Tarea principal',
      formatLabel: info.formatLabel,
      teamCount: info.suggested.teamCount,
      comodinesCount: info.suggested.comodinesCount
    };
  }

  function analyzeSession(session, presentPlayers, allPlayers) {
    if (!session) return null;
    const playersByName = buildPlayersByName(allPlayers);
    const planned = getSessionPlannedCounts(session, playersByName);

    let presentPor = 0;
    let presentJug = 0;
    for (const p of (presentPlayers || [])) {
      if (p && p.linea === 'POR') presentPor += 1;
      else presentJug += 1;
    }
    const present = { por: presentPor, jug: presentJug, total: presentPor + presentJug };
    const isAdapted = present.por !== planned.por || present.jug !== planned.jug;
    const deltaTotal = present.total - planned.total;

    const blocksById = new Map();
    for (const b of (session.bloques || [])) {
      blocksById.set(b.id, adaptBlock(b, present, planned, playersByName));
    }

    const primarySuggestion = pickPrimarySuggestion(session, blocksById);
    return {
      planned,
      present,
      isAdapted,
      deltaTotal,
      blocksById,
      primarySuggestion
    };
  }

  window.SessionAdapter = {
    detectBlockFormat,
    getBlockPlannedCounts,
    getSessionPlannedCounts,
    adaptBlock,
    analyzeSession
  };
})();
