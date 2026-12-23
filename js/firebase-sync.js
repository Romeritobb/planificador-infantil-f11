/* ==========================================================================
   Firebase Sync (solo vista del entrenador · index.html)
   - SDK modular ESM vía CDN (gstatic.com), compatible 100% con GitHub Pages.
   - Authentication (Email/Password + browserLocalPersistence).
   - Cloud Firestore (persistentLocalCache + onSnapshot en tiempo real).
   - Migración automática única desde localStorage al iniciar sesión.
   - NUNCA se carga en jugadores.html.
   ========================================================================== */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot
} from 'https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js';

const firebaseConfig = {
  apiKey: 'AIzaSyClEk4RMaHag5IPRZUlKpynPGZkvLRjPTA',
  authDomain: 'planificador-infantil-f11.firebaseapp.com',
  projectId: 'planificador-infantil-f11',
  storageBucket: 'planificador-infantil-f11.firebasestorage.app',
  messagingSenderId: '207323911243',
  appId: '1:207323911243:web:005a7ae85883d6c4b7a9ce'
};

function toXYObject(pt) {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const x = Number(pt[0]);
    const y = Number(pt[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
    return null;
  }
  if (typeof pt === 'object' && pt !== null) {
    const x = Number(pt.x);
    const y = Number(pt.y);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  }
  return null;
}

function sanitizeForFirestore(value) {
  if (value === null || value === undefined) return value;
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => {
      if (Array.isArray(item)) {
        const xy = toXYObject(item);
        return xy || { items: item.map(sanitizeForFirestore) };
      }
      return sanitizeForFirestore(item);
    });
  }
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    if ((k === 'balon' || k === 'desde' || k === 'hasta') && Array.isArray(v)) {
      const xy = toXYObject(v);
      out[k] = xy || null;
      continue;
    }
    if (k === 'posiciones' && v && typeof v === 'object' && !Array.isArray(v)) {
      const posMap = {};
      for (const [id, pt] of Object.entries(v)) {
        const xy = toXYObject(pt);
        if (xy) posMap[id] = xy;
      }
      out[k] = posMap;
      continue;
    }
    out[k] = sanitizeForFirestore(v);
  }
  return out;
}

const COL_ATTENDANCE = 'asistencia';
const COL_TEAMS = 'equipos_sesion';
const COL_BOARD_CUSTOM = 'pizarra_custom';
const MIGRATION_KEY_PREFIX = 'aranda_firebase_migrated_v1_';

function mapAuthError(code) {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/invalid-email':
      return 'El correo electrónico no tiene un formato válido.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos. Espera unos minutos antes de reintentar.';
    case 'auth/network-request-failed':
      return 'Sin conexión. Comprueba tu red para iniciar sesión.';
    case 'auth/user-disabled':
      return 'Esta cuenta ha sido deshabilitada.';
    default:
      return 'No se pudo iniciar sesión. Revisa tus datos o la conexión.';
  }
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

// Persistencia local de sesión entre visitas
setPersistence(auth, browserLocalPersistence).catch(() => {});

let db;
try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch {
  db = initializeFirestore(app, {});
}

// Estado interno de sincronización
const state = {
  user: null,
  attendance: null,
  boardCustomHandler: null,
  watchedDate: '',
  watchedBoardDate: '',
  unsubAttendance: null,
  unsubTeams: null,
  unsubBoardCustom: null,
  status: 'logged-out', // logged-out | syncing | synced | offline | error
  migrating: false,
  lastAttFromCache: false,
  lastAttPending: false,
  lastTeamsFromCache: false,
  lastTeamsPending: false,
  lastBoardFromCache: false,
  lastBoardPending: false
};

// Referencias DOM
const $btnSync = document.getElementById('btn-sync-auth');
const $syncDot = document.getElementById('sync-dot');
const $syncLabel = document.getElementById('sync-label');
const $modal = document.getElementById('auth-modal');
const $btnClose = document.getElementById('btn-auth-close');
const $loginSection = document.getElementById('auth-login-section');
const $loginForm = document.getElementById('auth-login-form');
const $emailInput = document.getElementById('auth-email');
const $passwordInput = document.getElementById('auth-password');
const $errorBox = document.getElementById('auth-error');
const $btnSubmit = document.getElementById('btn-auth-submit');
const $accountSection = document.getElementById('auth-account-section');
const $userEmail = document.getElementById('auth-user-email');
const $syncDetail = document.getElementById('auth-sync-detail');
const $btnLogout = document.getElementById('btn-auth-logout');

const STATUS_TEXT = {
  'logged-out': { pill: 'Iniciar sesión', detail: 'Modo local (sin sesión iniciada).' },
  syncing: { pill: 'Sincronizando…', detail: 'Enviando o recibiendo cambios de Firestore…' },
  synced: { pill: 'Sincronizado', detail: 'Tiempo real activo con Cloud Firestore.' },
  offline: { pill: 'Sin conexión', detail: 'Trabajando offline con caché local. Se sincronizará al volver la red.' },
  error: { pill: 'Error sync', detail: 'No se pudo sincronizar con Firestore. Revisa permisos o conexión.' }
};

function setSyncStatus(mode, customDetail) {
  state.status = mode;
  const info = STATUS_TEXT[mode] || STATUS_TEXT['logged-out'];
  if ($btnSync) {
    $btnSync.classList.remove('is-logged-out', 'is-syncing', 'is-synced', 'is-offline', 'is-error');
    $btnSync.classList.add(`is-${mode}`);
  }
  if ($syncDot) {
    $syncDot.classList.remove('is-logged-out', 'is-syncing', 'is-synced', 'is-offline', 'is-error');
    $syncDot.classList.add(`is-${mode}`);
  }
  if ($syncLabel) {
    $syncLabel.textContent = info.pill;
  }
  if ($syncDetail) {
    $syncDetail.textContent = customDetail || info.detail;
  }
}

function recomputeLiveStatus() {
  if (!state.user) {
    setSyncStatus('logged-out');
    return;
  }
  if (!navigator.onLine) {
    setSyncStatus('offline');
    return;
  }
  if (state.migrating || state.lastAttPending || state.lastTeamsPending || state.lastBoardPending) {
    setSyncStatus('syncing');
    return;
  }
  if (state.lastAttFromCache && state.lastTeamsFromCache && state.lastBoardFromCache) {
    setSyncStatus('offline', 'Usando caché local (esperando conexión con Firestore).');
    return;
  }
  setSyncStatus('synced');
}

function openModal() {
  if (!$modal) return;
  if ($errorBox) {
    $errorBox.hidden = true;
    $errorBox.textContent = '';
  }
  const signedIn = Boolean(state.user);
  if ($loginSection) $loginSection.hidden = signedIn;
  if ($accountSection) $accountSection.hidden = !signedIn;
  if (signedIn && $userEmail) {
    $userEmail.textContent = state.user.email || 'Entrenador autorizado';
  }
  $modal.hidden = false;
  if (!signedIn && $emailInput) {
    setTimeout(() => $emailInput.focus(), 40);
  }
}

function closeModal() {
  if (!$modal) return;
  $modal.hidden = true;
}

function unsubscribeAll() {
  if (typeof state.unsubAttendance === 'function') {
    state.unsubAttendance();
    state.unsubAttendance = null;
  }
  if (typeof state.unsubTeams === 'function') {
    state.unsubTeams();
    state.unsubTeams = null;
  }
  if (typeof state.unsubBoardCustom === 'function') {
    state.unsubBoardCustom();
    state.unsubBoardCustom = null;
  }
  state.watchedDate = '';
  state.watchedBoardDate = '';
}

function notifyCoach(msg, isErr = false) {
  if (state.attendance && typeof state.attendance.onNotify === 'function') {
    state.attendance.onNotify(msg, isErr);
  }
}

async function runOneTimeMigration(user) {
  if (!user || !state.attendance) return;
  const flagKey = `${MIGRATION_KEY_PREFIX}${user.uid}`;
  try {
    if (localStorage.getItem(flagKey) === '1') return;
  } catch {}

  state.migrating = true;
  recomputeLiveStatus();
  let migratedCount = 0;

  try {
    // 1. Migrar historial local de asistencia (solo fechas que aún no existan en Firestore)
    const localSessions = state.attendance.getLocalHistorySessions
      ? state.attendance.getLocalHistorySessions()
      : {};
    const localDates = Object.keys(localSessions || {});

    if (localDates.length > 0) {
      const remoteSnap = await getDocs(collection(db, COL_ATTENDANCE));
      const existingIds = new Set();
      remoteSnap.forEach((d) => existingIds.add(d.id));

      for (const fecha of localDates) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
        if (existingIds.has(fecha)) continue;
        const sess = localSessions[fecha];
        if (!sess || typeof sess !== 'object') continue;
        await setDoc(doc(db, COL_ATTENDANCE, fecha), {
          fecha,
          dia: String(sess.dia || ''),
          presentIds: Array.isArray(sess.presentIds) ? sess.presentIds : [],
          absences: sess.absences && typeof sess.absences === 'object' ? sess.absences : {},
          updatedAt: String(sess.updatedAt || new Date().toISOString()),
          updatedBy: user.uid
        }, { merge: true });
        migratedCount += 1;
      }
    }

    // 2. Migrar reparto manual activo de la fecha actual si no existe en Firestore
    const payload = state.attendance.getSessionTeamsPayload
      ? state.attendance.getSessionTeamsPayload()
      : null;
    if (payload && payload.hasLiveOverride && /^\d{4}-\d{2}-\d{2}$/.test(payload.fecha)) {
      const tRef = doc(db, COL_TEAMS, payload.fecha);
      const tSnap = await getDoc(tRef);
      if (!tSnap.exists()) {
        await setDoc(tRef, {
          ...payload,
          updatedBy: user.uid
        }, { merge: true });
      }
    }

    // 3. Migrar ediciones locales de pizarra 2D para la fecha activa si aún no existen en Firestore
    if (state.boardCustomHandler && typeof state.boardCustomHandler.getActiveDate === 'function') {
      const activeDate = state.boardCustomHandler.getActiveDate();
      const localBlocks = state.boardCustomHandler.getLocalBlocksForDate
        ? state.boardCustomHandler.getLocalBlocksForDate(activeDate)
        : {};
      if (/^\d{4}-\d{2}-\d{2}$/.test(activeDate || '') && Object.keys(localBlocks || {}).length > 0) {
        const bRef = doc(db, COL_BOARD_CUSTOM, activeDate);
        const bSnap = await getDoc(bRef);
        if (!bSnap.exists()) {
          await setDoc(bRef, {
            fecha: activeDate,
            blocks: sanitizeForFirestore(localBlocks),
            updatedAt: new Date().toISOString(),
            updatedBy: user.uid
          });
        }
      }
    }

    try {
      localStorage.setItem(flagKey, '1');
    } catch {}

    if (migratedCount > 0) {
      notifyCoach(`Migración completada: ${migratedCount} sesión(es) locales subidas a Firebase.`);
    }
  } catch (err) {
    // No marcamos el flag si falló para reintentar en la siguiente conexión
    console.error('[FirebaseSync] Error en migración automática:', err);
  } finally {
    state.migrating = false;
    recomputeLiveStatus();
  }
}

function startAttendanceListener() {
  if (typeof state.unsubAttendance === 'function') {
    state.unsubAttendance();
    state.unsubAttendance = null;
  }
  if (!state.user) return;

  state.unsubAttendance = onSnapshot(
    collection(db, COL_ATTENDANCE),
    { includeMetadataChanges: true },
    (snapshot) => {
      state.lastAttFromCache = snapshot.metadata.fromCache;
      state.lastAttPending = snapshot.metadata.hasPendingWrites;
      const remoteSessions = {};
      snapshot.forEach((d) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d.id)) {
          remoteSessions[d.id] = d.data();
        }
      });
      if (state.attendance && typeof state.attendance.applyRemoteHistory === 'function') {
        state.attendance.applyRemoteHistory(remoteSessions);
      }
      recomputeLiveStatus();
    },
    (err) => {
      console.error('[FirebaseSync] Error escuchando asistencia:', err);
      setSyncStatus('error', 'Sin permisos o error leyendo la colección "asistencia".');
    }
  );
}

function watchSessionTeams(fecha) {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(fecha || '') ? fecha : '';
  if (!cleanDate) return;
  if (state.watchedDate === cleanDate && state.unsubTeams) return;

  if (typeof state.unsubTeams === 'function') {
    state.unsubTeams();
    state.unsubTeams = null;
  }
  state.watchedDate = cleanDate;

  if (!state.user) return;

  state.unsubTeams = onSnapshot(
    doc(db, COL_TEAMS, cleanDate),
    { includeMetadataChanges: true },
    (docSnap) => {
      state.lastTeamsFromCache = docSnap.metadata.fromCache;
      state.lastTeamsPending = docSnap.metadata.hasPendingWrites;
      const data = docSnap.exists() ? docSnap.data() : null;
      if (state.attendance && typeof state.attendance.applyRemoteSessionTeams === 'function') {
        state.attendance.applyRemoteSessionTeams(cleanDate, data);
      }
      recomputeLiveStatus();
    },
    (err) => {
      console.error('[FirebaseSync] Error escuchando equipos_sesion:', err);
      setSyncStatus('error', 'Sin permisos o error leyendo la colección "equipos_sesion".');
    }
  );
}

function watchBoardCustom(fecha) {
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(fecha || '') ? fecha : '';
  if (!cleanDate) return;
  if (state.watchedBoardDate === cleanDate && state.unsubBoardCustom) return;

  if (typeof state.unsubBoardCustom === 'function') {
    state.unsubBoardCustom();
    state.unsubBoardCustom = null;
  }
  state.watchedBoardDate = cleanDate;

  if (!state.user) return;

  state.unsubBoardCustom = onSnapshot(
    doc(db, COL_BOARD_CUSTOM, cleanDate),
    { includeMetadataChanges: true },
    (docSnap) => {
      state.lastBoardFromCache = docSnap.metadata.fromCache;
      state.lastBoardPending = docSnap.metadata.hasPendingWrites;
      const data = docSnap.exists() ? docSnap.data() : null;
      const blocksMap = data && data.blocks && typeof data.blocks === 'object' ? data.blocks : {};
      if (state.boardCustomHandler && typeof state.boardCustomHandler.applyRemoteBoardCustom === 'function') {
        state.boardCustomHandler.applyRemoteBoardCustom(cleanDate, blocksMap);
      }
      recomputeLiveStatus();
    },
    (err) => {
      console.error('[FirebaseSync] Error escuchando pizarra_custom:', err);
      setSyncStatus('error', 'Sin permisos o error leyendo la colección "pizarra_custom".');
    }
  );
}

// Puente público hacia AttendanceManager (js/asistencia.js) y Pizarra 2D (js/app.js)
const syncBridge = {
  isAuthenticated() {
    return Boolean(state.user);
  },

  attachAttendance(instance) {
    if (!instance) return;
    state.attendance = instance;
    if (typeof instance.setCloudSync === 'function') {
      instance.setCloudSync(syncBridge);
    }
    if (state.user) {
      startAttendanceListener();
      if (instance.currentDate) {
        watchSessionTeams(instance.currentDate);
      }
    }
  },

  watchSessionTeams(fecha) {
    watchSessionTeams(fecha);
  },

  async saveAttendance(fecha, sessionObj) {
    if (!state.user || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !sessionObj) return;
    try {
      await setDoc(doc(db, COL_ATTENDANCE, fecha), {
        fecha,
        dia: String(sessionObj.dia || ''),
        presentIds: Array.isArray(sessionObj.presentIds) ? sessionObj.presentIds : [],
        absences: sessionObj.absences && typeof sessionObj.absences === 'object' ? sessionObj.absences : {},
        updatedAt: String(sessionObj.updatedAt || new Date().toISOString()),
        updatedBy: state.user.uid
      }, { merge: true });
    } catch (err) {
      console.error('[FirebaseSync] Error guardando asistencia:', err);
      setSyncStatus('error', 'No se pudo guardar asistencia en la nube.');
    }
  },

  async deleteAttendance(fecha) {
    if (!state.user || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return;
    try {
      await deleteDoc(doc(db, COL_ATTENDANCE, fecha));
    } catch (err) {
      console.error('[FirebaseSync] Error borrando asistencia:', err);
      setSyncStatus('error', 'No se pudo borrar la sesión en la nube.');
    }
  },

  async saveSessionTeams(fecha, payload) {
    if (!state.user || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '') || !payload) return;
    try {
      await setDoc(doc(db, COL_TEAMS, fecha), {
        ...payload,
        fecha,
        updatedAt: new Date().toISOString(),
        updatedBy: state.user.uid
      });
    } catch (err) {
      console.error('[FirebaseSync] Error guardando equipos_sesion:', err);
      setSyncStatus('error', 'No se pudo guardar el reparto de equipos en la nube.');
    }
  },

  async deleteSessionTeams(fecha) {
    if (!state.user || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return;
    try {
      await deleteDoc(doc(db, COL_TEAMS, fecha));
    } catch (err) {
      console.error('[FirebaseSync] Error borrando equipos_sesion:', err);
      setSyncStatus('error', 'No se pudo restaurar el reparto en la nube.');
    }
  },

  attachBoardCustom(handler) {
    if (!handler) return;
    state.boardCustomHandler = handler;
    if (state.user && typeof handler.getActiveDate === 'function') {
      const d = handler.getActiveDate();
      if (d) watchBoardCustom(d);
    }
  },

  watchBoardCustom(fecha) {
    watchBoardCustom(fecha);
  },

  async saveBoardCustom(fecha, blocksMap) {
    if (!state.user || !/^\d{4}-\d{2}-\d{2}$/.test(fecha || '')) return;
    const cleanBlocks = blocksMap && typeof blocksMap === 'object' ? sanitizeForFirestore(blocksMap) : {};
    try {
      if (Object.keys(cleanBlocks).length === 0) {
        await deleteDoc(doc(db, COL_BOARD_CUSTOM, fecha));
      } else {
        await setDoc(doc(db, COL_BOARD_CUSTOM, fecha), {
          fecha,
          blocks: cleanBlocks,
          updatedAt: new Date().toISOString(),
          updatedBy: state.user.uid
        });
      }
    } catch (err) {
      console.error('[FirebaseSync] Error guardando pizarra_custom:', err);
      setSyncStatus('error', 'No se pudieron guardar los ajustes de pizarra en la nube.');
    }
  }
};

// Eventos UI
if ($btnSync) $btnSync.addEventListener('click', openModal);
if ($btnClose) $btnClose.addEventListener('click', closeModal);
if ($modal) {
  $modal.addEventListener('click', (ev) => {
    if (ev.target === $modal) closeModal();
  });
}
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && $modal && !$modal.hidden) {
    closeModal();
  }
});

if ($loginForm) {
  $loginForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const email = ($emailInput?.value || '').trim();
    const pass = $passwordInput?.value || '';
    if (!email || !pass) return;

    if ($errorBox) {
      $errorBox.hidden = true;
      $errorBox.textContent = '';
    }
    if ($btnSubmit) {
      $btnSubmit.disabled = true;
      $btnSubmit.textContent = 'Entrando…';
    }

    try {
      await signInWithEmailAndPassword(auth, email, pass);
      if ($passwordInput) $passwordInput.value = '';
      closeModal();
      notifyCoach('Sesión iniciada. Sincronización en tiempo real activa.');
    } catch (err) {
      if ($errorBox) {
        $errorBox.textContent = mapAuthError(err && err.code);
        $errorBox.hidden = false;
      }
    } finally {
      if ($btnSubmit) {
        $btnSubmit.disabled = false;
        $btnSubmit.textContent = 'Iniciar sesión';
      }
    }
  });
}

if ($btnLogout) {
  $btnLogout.addEventListener('click', async () => {
    try {
      await signOut(auth);
      closeModal();
      notifyCoach('Sesión cerrada. La app sigue funcionando en modo local.');
    } catch (err) {
      console.error('[FirebaseSync] Error cerrando sesión:', err);
    }
  });
}

window.addEventListener('online', recomputeLiveStatus);
window.addEventListener('offline', recomputeLiveStatus);

// Suscripción al estado de sesión persistente
onAuthStateChanged(auth, async (user) => {
  state.user = user || null;
  if (!user) {
    unsubscribeAll();
    setSyncStatus('logged-out');
    if ($loginSection) $loginSection.hidden = false;
    if ($accountSection) $accountSection.hidden = true;
    return;
  }

  if ($userEmail) $userEmail.textContent = user.email || 'Entrenador autorizado';
  if ($loginSection) $loginSection.hidden = true;
  if ($accountSection) $accountSection.hidden = false;
  setSyncStatus('syncing');

  if (state.attendance) {
    await runOneTimeMigration(user);
    startAttendanceListener();
    if (state.attendance.currentDate) {
      watchSessionTeams(state.attendance.currentDate);
    }
  } else {
    recomputeLiveStatus();
  }
  if (state.boardCustomHandler && typeof state.boardCustomHandler.getActiveDate === 'function') {
    const activeBoardDate = state.boardCustomHandler.getActiveDate();
    if (activeBoardDate) watchBoardCustom(activeBoardDate);
  }
});

// Exponer globalmente y enlazar si AttendanceManager / Pizarra ya se crearon antes
window.FirebaseSync = syncBridge;
if (window.__arandaAttendance) {
  syncBridge.attachAttendance(window.__arandaAttendance);
}
if (window.__arandaBoardCustomHandler) {
  syncBridge.attachBoardCustom(window.__arandaBoardCustomHandler);
}
