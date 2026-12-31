// Usa la configurazione centralizzata da js/config.js (con fallback)
const SUPABASE_URL = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.URL) || 'https://api.158.180.239.147.sslip.io';
const SUPABASE_ANON_KEY = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.ANON_KEY) || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzkxNDQ4MTcwLCJleHAiOjIxMDY4MDgxNzB9.v6w9RwQBBKxdC0-sN08whXB0NjRbWgy_tCzuX_piuWk';

const supabaseClient = (window.getSupabaseClient && window.getSupabaseClient()) || supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let allProfiles = [];
let currentProfile = null;
let currentStatus = null; // for timbratore
let lastRecordId = null;
let isBossMode = false;
let bossAziende = [];
let bossUser = null;
let sessionLoginPin = null;
let isFirstLoginPinPrompt = false;
let activeEmpWeek = null;
let activeEmpDayIso = null;

const NOMI_GIORNI_BASE = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const DAYS_ORDER = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];

function escHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function setActiveTab(targetId) {
    const navItems = document.querySelectorAll('.nav-item');
    const views = document.querySelectorAll('.view');
    navItems.forEach(n => n.classList.toggle('active', n.dataset.target === targetId));
    views.forEach(v => v.classList.toggle('active', v.id === targetId));
}

async function fetchBossAziende(userId) {
    const { data: rpcAz, error: rpcErr } = await supabaseClient.rpc('get_my_aziende');
    if (!rpcErr && Array.isArray(rpcAz)) return rpcAz;

    const { data: profList } = await supabaseClient
        .from('profili')
        .select('azienda_id')
        .eq('id', userId);
    const ids = (profList || []).map(p => p.azienda_id).filter(Boolean);
    if (ids.length === 0) return [];
    const { data: azList } = await supabaseClient.from('aziende').select('*').in('id', ids);
    return azList || [];
}

function makeBossProfile(user, az) {
    return {
        id: user.id,
        azienda_id: az.id,
        name: 'ADMIN',
        email: user.email || '',
        reparto: 'Responsabile',
        role: 'Responsabile',
        nome_ristorante: az.nome_ristorante || 'Attività',
        aziende: {
            nome_ristorante: az.nome_ristorante || 'Attività',
            moduli_attivi: az.moduli_attivi || null
        }
    };
}

function enterBossMode(user, aziende) {
    isBossMode = true;
    bossUser = user;
    bossAziende = aziende;
    currentProfile = makeBossProfile(user, aziende[0]);

    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';

    const select = document.getElementById('azienda-select');
    select.innerHTML = '';
    aziende.forEach(az => {
        const opt = document.createElement('option');
        opt.value = az.id;
        opt.textContent = az.nome_ristorante || 'Attività';
        if (az.id === currentProfile.azienda_id) opt.selected = true;
        select.appendChild(opt);
    });

    // Nascondi tab dipendente, mostra tab Capo
    ['nav-turni', 'nav-timbratore', 'nav-richieste'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    ['nav-boss-giorno', 'nav-boss-conferme', 'nav-boss-assenze'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'flex';
    });
    const navBossPresenti = document.getElementById('nav-boss-presenti');
    if (navBossPresenti) {
        const timbEnabled = currentProfile?.aziende?.moduli_attivi?.mod_timbratore !== false;
        navBossPresenti.style.display = timbEnabled ? 'flex' : 'none';
    }

    const gridLink = document.getElementById('boss-open-grid-link');
    if (gridLink) gridLink.style.display = 'block';

    const changePinBtn = document.getElementById('btn-open-change-pin');
    if (changePinBtn) changePinBtn.style.display = 'none';
    const colorCard = document.getElementById('emp-color-card');
    if (colorCard) colorCard.style.display = 'none';

    const pushCard = document.getElementById('mod-notifiche-card');
    if (pushCard) pushCard.style.display = 'block';

    updateProfileView();
    setActiveTab('view-boss-giorno');
    loadBossData({ resetSelection: true });
}

async function loadBossData(options = {}) {
    if (!isBossMode || !currentProfile) return;
    if (window.TurniBossOverview && window.TurniBossOverview.renderBossAppViews) {
        window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id, {
            onToast: showEmployeeToast,
            resetSelection: Boolean(options.resetSelection)
        });
    }
    loadNotifications();
    setupRealtimeChannel();
    maybeShowPushPrompt();
}

function normalizeProfile(p) {
    if (!p) return p;
    const nomeRistorante = p.nome_ristorante || (p.aziende && p.aziende.nome_ristorante) || 'Azienda';
    const moduliAttivi = p.moduli_attivi || (p.aziende && p.aziende.moduli_attivi) || null;
    const reparto = p.reparto || p.role || 'Staff';
    return {
        id: p.id,
        azienda_id: p.azienda_id,
        name: p.name,
        email: p.email,
        reparto: reparto,
        role: p.role || reparto,
        pin_cambiato: Boolean(p.pin_cambiato),
        nome_ristorante: nomeRistorante,
        aziende: {
            nome_ristorante: nomeRistorante,
            moduli_attivi: moduliAttivi
        }
    };
}

document.addEventListener('DOMContentLoaded', async () => {
    const savedMode = localStorage.getItem('tc_app_mode');
    const savedProfiles = localStorage.getItem('tc_employee_profiles');

    if (savedMode === 'boss' || !savedProfiles) {
        try {
            const { data: { session } } = await supabaseClient.auth.getSession();
            if (session && session.user) {
                const aziende = await fetchBossAziende(session.user.id);
                if (aziende.length > 0) {
                    localStorage.setItem('tc_app_mode', 'boss');
                    enterBossMode(session.user, aziende);
                }
            }
        } catch (e) {
            console.warn('Errore ripristino sessione capo:', e);
        }
    }

    if (!isBossMode && savedProfiles) {
        try {
            allProfiles = JSON.parse(savedProfiles).map(normalizeProfile);
            currentProfile = allProfiles[0];
            if (currentProfile) {
                showApp();
                loadData();
            }
        } catch (e) {
            localStorage.removeItem('tc_employee_profiles');
        }
    }

    // Login Form
    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value.trim();
        const password = document.getElementById('login-password').value.trim();
        const btn = document.getElementById('login-btn');
        const err = document.getElementById('login-error');
        
        btn.textContent = 'Accesso in corso...';
        btn.disabled = true;
        err.style.display = 'none';

        try {
            let staffData = null;

            // Uso della funzione RPC sicura (SECURITY DEFINER, non espone password a client anonimi)
            const { data: rpcData, error: rpcError } = await supabaseClient
                .rpc('verify_staff_credentials', { p_email: email, p_password: password });

            if (!rpcError && rpcData && rpcData.length > 0) {
                staffData = rpcData;
            } else if (rpcError && rpcError.code === 'PGRST202') {
                // Fallback solo se la funzione RPC non è stata ancora creata nel DB
                const { data: directData, error: directError } = await supabaseClient
                    .from('staff')
                    .select('id, azienda_id, name, email, reparto, aziende(nome_ristorante, moduli_attivi)')
                    .eq('email', email)
                    .eq('password', password);
                
                if (directError) throw directError;
                staffData = directData;
            }

            if (staffData && staffData.length > 0) {
                isBossMode = false;
                sessionLoginPin = password;
                localStorage.removeItem('tc_app_mode');
                allProfiles = staffData.map(normalizeProfile);
                currentProfile = allProfiles[0];
                localStorage.setItem('tc_employee_profiles', JSON.stringify(allProfiles));
                showApp();
                loadData({ justLoggedIn: true });
            } else if (email.includes('@')) {
                // Se non è un dipendente, prova accesso come Responsabile/Capo (Supabase Auth)
                const { data: authData, error: authErr } = await supabaseClient.auth.signInWithPassword({ email, password });
                if (!authErr && authData && authData.user) {
                    const aziende = await fetchBossAziende(authData.user.id);
                    if (aziende.length > 0) {
                        localStorage.removeItem('tc_employee_profiles');
                        localStorage.setItem('tc_app_mode', 'boss');
                        enterBossMode(authData.user, aziende);
                    } else {
                        err.textContent = 'Nessuna attività associata a questo account.';
                        err.style.display = 'block';
                    }
                } else {
                    err.textContent = 'Credenziali non valide.';
                    err.style.display = 'block';
                }
            } else {
                err.textContent = 'Credenziali non valide.';
                err.style.display = 'block';
            }
        } catch (e) {
            console.error(e);
            err.textContent = 'Errore di connessione o credenziali non valide.';
            err.style.display = 'block';
        }

        btn.textContent = 'Accedi';
        btn.disabled = false;
    });

    document.getElementById('logout-btn').addEventListener('click', async () => {
        sessionLoginPin = null;
        localStorage.removeItem('tc_employee_profiles');
        localStorage.removeItem('tc_app_mode');
        try { await supabaseClient.auth.signOut(); } catch (_) {}
        window.location.reload();
    });

    const navItems = document.querySelectorAll('.nav-item');

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            setActiveTab(item.dataset.target);
        });
    });

    setInterval(() => {
        const now = new Date();
        document.getElementById('app-clock').textContent = now.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }, 1000);

    setupSwipe();

    document.getElementById('absence-form').addEventListener('submit', submitAbsence);
    
    document.getElementById('azienda-select').addEventListener('change', (e) => {
        if (isBossMode) {
            const az = bossAziende.find(a => String(a.id) === String(e.target.value));
            if (az && bossUser) {
                currentProfile = makeBossProfile(bossUser, az);
                const navBossPresenti = document.getElementById('nav-boss-presenti');
                if (navBossPresenti) {
                    const timbEnabled = az.moduli_attivi?.mod_timbratore !== false;
                    navBossPresenti.style.display = timbEnabled ? 'flex' : 'none';
                }
                updateProfileView();
                loadBossData({ resetSelection: true });
            }
            return;
        }
        currentProfile = allProfiles.find(p => String(p.azienda_id) === String(e.target.value));
        applyModules();
        updateProfileView();
        loadData();
    });
});

const DEFAULT_EMP_COLOR = '#2563eb';

function getEmpColorStorageKey() {
    if (!currentProfile) return 'turnicloud_emp_color_default';
    return `turnicloud_emp_color_${currentProfile.azienda_id || 'az'}_${currentProfile.name || 'user'}`;
}

function getContrastTextColor(hex) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return '#ffffff';
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const toLin = c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const lum = 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
    return lum > 0.52 ? '#0f172a' : '#ffffff';
}

function darkenHex(hex, factor = 0.82) {
    const clean = String(hex || '').replace('#', '');
    if (clean.length !== 6) return '#1d4ed8';
    const ch = (start) => Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(start, start + 2), 16) * factor)));
    return '#' + [ch(0), ch(2), ch(4)].map(n => n.toString(16).padStart(2, '0')).join('');
}

function applyEmployeeNameColor(hex, persist = true) {
    const valid = /^#[0-9a-fA-F]{6}$/.test(String(hex || '')) ? String(hex).toLowerCase() : DEFAULT_EMP_COLOR;
    const border = darkenHex(valid, 0.8);
    const text = getContrastTextColor(valid);
    document.documentElement.style.setProperty('--my-chip-bg', valid);
    document.documentElement.style.setProperty('--my-chip-border', border);
    document.documentElement.style.setProperty('--my-chip-text', text);

    document.querySelectorAll('#emp-color-swatches .color-swatch').forEach(btn => {
        btn.classList.toggle('active', String(btn.dataset.color || '').toLowerCase() === valid);
    });
    const customInput = document.getElementById('emp-color-custom');
    if (customInput) customInput.value = valid;
    const preview = document.getElementById('emp-color-preview');
    if (preview && currentProfile && !isBossMode) {
        preview.textContent = `👤 ${currentProfile.name} (Tu)`;
    }
    if (persist && currentProfile && !isBossMode) {
        try { localStorage.setItem(getEmpColorStorageKey(), valid); } catch (_) {}
    }
}

function initEmployeeColorPicker() {
    const card = document.getElementById('emp-color-card');
    if (card) card.style.display = isBossMode ? 'none' : 'block';
    if (isBossMode || !currentProfile) return;

    let saved = DEFAULT_EMP_COLOR;
    try { saved = localStorage.getItem(getEmpColorStorageKey()) || DEFAULT_EMP_COLOR; } catch (_) {}
    applyEmployeeNameColor(saved, false);

    if (card && !card.dataset.bound) {
        card.dataset.bound = '1';
        card.querySelectorAll('#emp-color-swatches .color-swatch').forEach(btn => {
            btn.addEventListener('click', () => {
                applyEmployeeNameColor(btn.dataset.color, true);
                showEmployeeToast('🎨 Colore aggiornato', 'Il tuo nome ora è evidenziato con il nuovo colore.');
            });
        });
        document.getElementById('emp-color-custom')?.addEventListener('input', (e) => {
            applyEmployeeNameColor(e.target.value, true);
        });
        document.getElementById('emp-color-reset')?.addEventListener('click', () => {
            applyEmployeeNameColor(DEFAULT_EMP_COLOR, true);
            showEmployeeToast('🎨 Colore ripristinato', 'Tornato al blu predefinito.');
        });
    }

    const quickBtn = document.getElementById('btn-quick-emp-color');
    if (quickBtn && !quickBtn.dataset.bound) {
        quickBtn.dataset.bound = '1';
        quickBtn.addEventListener('click', () => {
            setActiveTab('view-profilo');
            setTimeout(() => {
                document.getElementById('emp-color-card')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 80);
        });
    }
}

function showApp() {
    isBossMode = false;
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';

    // Mostra tab dipendente, nascondi tab Capo
    ['nav-boss-giorno', 'nav-boss-conferme', 'nav-boss-presenti', 'nav-boss-assenze'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });
    const gridLink = document.getElementById('boss-open-grid-link');
    if (gridLink) gridLink.style.display = 'none';
    const changePinBtn = document.getElementById('btn-open-change-pin');
    if (changePinBtn) changePinBtn.style.display = 'block';
    initEmployeeColorPicker();
    const navTurni = document.getElementById('nav-turni');
    if (navTurni) navTurni.style.display = 'flex';
    setActiveTab('view-turni');
    
    const select = document.getElementById('azienda-select');
    select.innerHTML = '';
    allProfiles.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.azienda_id;
        opt.textContent = p.nome_ristorante || (p.aziende ? p.aziende.nome_ristorante : 'Azienda Sconosciuta');
        if (p.azienda_id === currentProfile.azienda_id) opt.selected = true;
        select.appendChild(opt);
    });

    applyModules();
    updateProfileView();
}

async function applyModules() {
    let moduli = {
        mod_timbratore: true,
        mod_assenze: true,
        mod_notifiche_push: false
    };

    if (currentProfile && currentProfile.azienda_id) {
        // Fetch di sicurezza se la RPC di login non ha caricato i moduli
        const { data: azData } = await supabaseClient
            .from('aziende')
            .select('moduli_attivi')
            .eq('id', currentProfile.azienda_id)
            .single();
            
        if (azData && azData.moduli_attivi) {
            moduli = azData.moduli_attivi;
        } else if (currentProfile.aziende && currentProfile.aziende.moduli_attivi) {
            moduli = currentProfile.aziende.moduli_attivi;
        }
    }

    // Toggle Timbratore
    const navTimbratore = document.getElementById('nav-timbratore');
    if (navTimbratore) navTimbratore.style.display = moduli.mod_timbratore ? 'flex' : 'none';

    // Toggle Assenze
    const navRichieste = document.getElementById('nav-richieste');
    if (navRichieste) navRichieste.style.display = moduli.mod_assenze ? 'flex' : 'none';

    // Toggle Push
    const pushCard = document.getElementById('mod-notifiche-card');
    if (pushCard) pushCard.style.display = moduli.mod_notifiche_push ? 'block' : 'none';
}

function updateProfileView() {
    const displayName = isBossMode ? (currentProfile.email ? currentProfile.email.split('@')[0] : 'Capo') : currentProfile.name.split(' ')[0];
    document.getElementById('user-name').textContent = displayName;
    document.getElementById('user-avatar').textContent = displayName.charAt(0).toUpperCase();
    
    document.getElementById('prof-name').textContent = isBossMode ? 'Responsabile (ADMIN)' : currentProfile.name;
    document.getElementById('prof-email').textContent = currentProfile.email || 'N/D';
    document.getElementById('prof-reparto').textContent = currentProfile.reparto || currentProfile.role || 'N/D';

    const hour = new Date().getHours();
    let greeting = 'Buongiorno,';
    if (hour >= 14 && hour < 18) greeting = 'Buon pomeriggio,';
    else if (hour >= 18) greeting = 'Buonasera,';
    document.getElementById('greeting').textContent = greeting;
}

async function loadData(opts = {}) {
    loadShifts();
    checkTimbratoreStatus();
    loadAbsences();
    loadNotifications();
    setupRealtimeChannel();
    if (!isBossMode && opts.justLoggedIn && currentProfile && currentProfile.pin_cambiato !== true) {
        openChangePinModal(true);
    } else {
        maybeShowPushPrompt();
    }
}

function getLocalTodayIso() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function buildEmpWeekDays(startDateStr) {
    const todayIso = getLocalTodayIso();
    const parts = String(startDateStr || '').split('T')[0].split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) {
        return DAYS_ORDER.map(dayName => ({
            iso: dayName.toLowerCase(),
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: '',
            fullLabel: dayName,
            isToday: false
        }));
    }

    const base = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(base.getTime())) {
        return DAYS_ORDER.map(dayName => ({
            iso: dayName.toLowerCase(),
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: '',
            fullLabel: dayName,
            isToday: false
        }));
    }

    const days = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(base);
        d.setDate(base.getDate() + i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const dayName = NOMI_GIORNI_BASE[d.getDay()];
        days.push({
            iso,
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: String(d.getDate()),
            fullLabel: capitalize(d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })),
            isToday: iso === todayIso
        });
    }
    return days;
}

function getShiftSortWeight(labelLower) {
    if (labelLower.includes('mattin') || labelLower.includes('camere')) return 1;
    if (labelLower.includes('pranzo')) return 2;
    if (labelLower.includes('cena') || labelLower.includes('sera')) return 3;
    return 4;
}

function buildEmpDayShiftsHtml(datiGriglia, dayObj, profile) {
    const prefix = `${dayObj.dayKey}-`;
    const myNameLower = (profile.name || '').trim().toLowerCase();
    const myReparto = (profile.reparto || 'Staff').trim();
    const myRepartoLower = myReparto.toLowerCase();

    const shifts = [];
    let anyDubbioOnDay = false;

    for (const [key, staffArray] of Object.entries(datiGriglia || {})) {
        if (key.startsWith('_metadata') || !Array.isArray(staffArray)) continue;
        const keyLower = key.toLowerCase();
        if (!keyLower.startsWith(prefix)) continue;

        const shiftKey = key.slice(prefix.length);
        const shiftLabel = capitalize(shiftKey.replace(/_/g, ' ').replace(/-/g, ' ').trim());
        const shiftLabelLower = shiftLabel.toLowerCase();

        const people = staffArray
            .filter(p => p && p.name && String(p.name).trim())
            .map(p => ({
                name: String(p.name).trim(),
                inDubbio: Boolean(p.inDubbio),
                timeTag: p.timeTag ? String(p.timeTag).trim() : ''
            }));
        if (!people.length) continue;

        const myEntry = people.find(p => p.name.toLowerCase() === myNameLower) || null;
        const iWorkThisShift = Boolean(myEntry);
        const matchesMyReparto = Boolean(
            myRepartoLower
            && myRepartoLower !== 'staff'
            && (shiftLabelLower.includes(myRepartoLower) || myRepartoLower.includes(shiftLabelLower))
        );

        if (!iWorkThisShift && !matchesMyReparto) continue;

        if (people.some(p => p.inDubbio)) anyDubbioOnDay = true;
        shifts.push({ shiftLabel, shiftLabelLower, people, myEntry, iWorkThisShift });
    }

    shifts.sort((a, b) => {
        const wa = getShiftSortWeight(a.shiftLabelLower);
        const wb = getShiftSortWeight(b.shiftLabelLower);
        if (wa !== wb) return wa - wb;
        return a.shiftLabel.localeCompare(b.shiftLabel, 'it');
    });

    const myShiftsToday = shifts.filter(s => s.iWorkThisShift);
    const allMyDubbio = myShiftsToday.length > 0 && myShiftsToday.every(s => s.myEntry && s.myEntry.inDubbio);
    const summaryText = myShiftsToday.length > 0
        ? myShiftsToday.map(s => `${s.shiftLabel}${s.myEntry && s.myEntry.inDubbio ? ' (?)' : ''}`).join(', ')
        : '';

    const cardsHtml = shifts.map(s => {
        const isMyDubbio = Boolean(s.myEntry && s.myEntry.inDubbio);
        const sortedPeople = s.people.slice().sort((a, b) => {
            const aMe = a.name.toLowerCase() === myNameLower;
            const bMe = b.name.toLowerCase() === myNameLower;
            if (aMe !== bMe) return aMe ? -1 : 1;
            if (a.inDubbio !== b.inDubbio) return a.inDubbio ? 1 : -1;
            return a.name.localeCompare(b.name, 'it');
        });

        const chipsHtml = sortedPeople.map(p => {
            const isMe = p.name.toLowerCase() === myNameLower;
            const classes = ['emp-staff-chip', isMe ? 'is-me' : '', p.inDubbio ? 'dubbio' : ''].filter(Boolean).join(' ');
            const icon = p.inDubbio ? '❓ ' : (isMe ? '👤 ' : '');
            const label = isMe ? `${escHtml(p.name)} (Tu)` : escHtml(p.name);
            const tag = p.timeTag ? `<span style="font-size:11px; opacity:0.85; font-weight:600;">· ${escHtml(p.timeTag)}</span>` : '';
            return `<span class="${classes}">${icon}${label}${tag}</span>`;
        }).join('');

        const borderColor = s.iWorkThisShift ? (isMyDubbio ? '#f59e0b' : 'var(--my-chip-bg, #2563eb)') : '#cbd5e1';
        const bgColor = s.iWorkThisShift ? '#ffffff' : '#f8fafc';
        const badgeHtml = s.iWorkThisShift
            ? (isMyDubbio
                ? '<span style="background:#fef3c7; color:#92400e; border:1px dashed #f59e0b; padding:3px 9px; border-radius:999px; font-size:10.5px; font-weight:800;">❓ IN DUBBIO</span>'
                : '<span style="background:var(--my-chip-bg, #2563eb); color:var(--my-chip-text, #ffffff); padding:3px 9px; border-radius:999px; font-size:10.5px; font-weight:800;">✅ IL TUO TURNO</span>')
            : `<span style="background:#e2e8f0; color:#475569; padding:3px 9px; border-radius:999px; font-size:10.5px; font-weight:700;">Altro turno · ${escHtml(myReparto)}</span>`;

        return `
            <div style="background:${bgColor}; border:1px solid ${s.iWorkThisShift ? '#bfdbfe' : '#e2e8f0'}; border-left:4px solid ${borderColor}; border-radius:16px; padding:14px 16px; margin-bottom:11px; box-shadow:${s.iWorkThisShift ? '0 4px 12px rgba(37,99,235,0.08)' : 'none'};">
                <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px;">
                    <div style="font-size:15px; font-weight:800; color:${s.iWorkThisShift ? '#0f172a' : '#475569'};">${escHtml(s.shiftLabel)}</div>
                    ${badgeHtml}
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:7px;">${chipsHtml}</div>
            </div>
        `;
    }).join('');

    return `
        <div style="background:white; border:1px solid #e2e8f0; border-radius:16px; padding:13px 15px; margin-bottom:12px;">
            <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px;">
                <div style="display:flex; align-items:center; gap:7px;">
                    <strong style="font-size:15.5px; color:#0f172a;">${escHtml(dayObj.fullLabel)}</strong>
                    ${dayObj.isToday ? '<span style="background:#dcfce7; color:#15803d; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">OGGI</span>' : ''}
                </div>
                <span style="background:#eff6ff; color:#1d4ed8; padding:3px 10px; border-radius:999px; font-size:11.5px; font-weight:700;">${escHtml(myReparto)}</span>
            </div>
            ${summaryText ? `<div style="margin-top:6px; font-size:13px; font-weight:700; color:${allMyDubbio ? '#b45309' : '#15803d'};">${allMyDubbio ? '❓ In dubbio:' : '✅ Lavori:'} ${escHtml(summaryText)}</div>` : ''}
        </div>
        ${cardsHtml}
        ${anyDubbioOnDay ? '<div style="font-size:11.5px; color:#92400e; font-weight:600; margin:2px 2px 6px;">❓ = Turno in dubbio</div>' : ''}
    `;
}

async function loadShifts(overrideWeek = null) {
    const list = document.getElementById('turni-list');
    if (!list || !currentProfile) return;
    if (overrideWeek) activeEmpWeek = overrideWeek;

    try {
        const [{ data: griglie }, { data: confermeData }] = await Promise.all([
            supabaseClient
                .from('griglie_turni')
                .select('*')
                .eq('azienda_id', currentProfile.azienda_id)
                .eq('pubblicato', true)
                .order('data_lunedi', { ascending: false })
                .limit(6),
            supabaseClient
                .from('conferme_turni')
                .select('data_lunedi, confermato_il')
                .eq('azienda_id', currentProfile.azienda_id)
                .eq('nome_dipendente', currentProfile.name)
        ]);

        const confermeMap = {};
        (confermeData || []).forEach(c => {
            confermeMap[c.data_lunedi] = c.confermato_il;
        });

        if (!griglie || griglie.length === 0) {
            list.innerHTML = '<div class="empty-state"><div class="empty-icon">🏖️</div><div>Nessun turno pubblicato.</div></div>';
            return;
        }

        const selectedGrid = griglie.find(g => g.data_lunedi === activeEmpWeek) || griglie[0];
        activeEmpWeek = selectedGrid.data_lunedi;
        const isLatestPublished = selectedGrid.data_lunedi === griglie[0].data_lunedi;
        const dati = selectedGrid.dati_griglia || {};
        const confirmedAt = confermeMap[selectedGrid.data_lunedi];

        const weekOptionsHtml = griglie.map((g, i) => {
            const gDati = g.dati_griglia || {};
            const title = (gDati._metadata_title && String(gDati._metadata_title).trim())
                || ('Settimana del ' + new Date(g.data_lunedi).toLocaleDateString('it-IT'));
            const sel = g.data_lunedi === activeEmpWeek ? 'selected' : '';
            return `<option value="${escHtml(g.data_lunedi)}" ${sel}>${escHtml(title)}${i === 0 ? ' 🟢' : ''}</option>`;
        }).join('');

        let html = `<select id="emp-week-select" class="login-input" style="background:white; margin-bottom:12px;">${weekOptionsHtml}</select>`;

        const weekDays = buildEmpWeekDays(selectedGrid.data_lunedi);
        const myNameLower = (currentProfile.name || '').trim().toLowerCase();
        const myWorkingDays = weekDays.filter(dayObj => {
            const prefix = `${dayObj.dayKey}-`;
            return Object.entries(dati).some(([key, staffArray]) => {
                if (key.startsWith('_metadata') || !Array.isArray(staffArray)) return false;
                if (!key.toLowerCase().startsWith(prefix)) return false;
                return staffArray.some(s => s && s.name && String(s.name).trim().toLowerCase() === myNameLower);
            });
        });

        if (myWorkingDays.length === 0) {
            html += '<div class="empty-state" style="padding:36px 20px;"><div class="empty-icon">🏖️</div><div style="font-weight:600; color:#475569;">Nessun turno assegnato in questa settimana.</div></div>';
            list.innerHTML = html;
            document.getElementById('emp-week-select')?.addEventListener('change', (e) => {
                loadShifts(e.target.value);
            });
            return;
        }

        if (isLatestPublished) {
            if (confirmedAt) {
                const d = new Date(confirmedAt);
                const dateStr = d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
                const timeStr = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                html += `
                    <div style="background: #dcfce7; border: 1px solid #86efac; color: #166534; padding: 12px 16px; border-radius: 14px; font-size: 13.5px; font-weight: 700; margin-bottom: 14px; display: flex; align-items: center; justify-content: center; gap: 8px;">
                        ✅ Turni confermati il ${dateStr} alle ${timeStr}
                    </div>
                `;
            } else {
                html += `
                    <button type="button" onclick="window.confermaTurniSettimana('${selectedGrid.data_lunedi}', this)" style="width: 100%; background: #10b981; color: white; border: none; border-radius: 14px; padding: 14px 16px; font-size: 15px; font-weight: 700; margin-bottom: 14px; cursor: pointer; box-shadow: 0 6px 14px rgba(16, 185, 129, 0.25); display: flex; align-items: center; justify-content: center; gap: 8px;">
                        ✅ Ho visto e confermo questi turni
                    </button>
                `;
            }
        } else if (confirmedAt) {
            const d = new Date(confirmedAt);
            const dateStr = d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
            const timeStr = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
            html += `
                <div style="background: #f1f5f9; border: 1px solid #e2e8f0; color: #64748b; padding: 8px 12px; border-radius: 10px; font-size: 12px; font-weight: 600; margin-bottom: 12px; text-align: center;">
                    ✅ Confermato il ${dateStr} alle ${timeStr}
                </div>
            `;
        }

        const todayIso = getLocalTodayIso();
        const selectedDay = overrideWeek
            ? (myWorkingDays.find(d => d.isToday) || myWorkingDays.find(d => d.iso >= todayIso) || myWorkingDays[0])
            : (myWorkingDays.find(d => d.iso === activeEmpDayIso)
                || myWorkingDays.find(d => d.isToday)
                || myWorkingDays.find(d => d.iso >= todayIso)
                || myWorkingDays[0]);
        activeEmpDayIso = selectedDay.iso;

        const dayPillsHtml = myWorkingDays.map(d => {
            const cls = ['emp-day-pill', d.isToday ? 'is-today' : '', d.iso === selectedDay.iso ? 'active' : ''].filter(Boolean).join(' ');
            return `<button type="button" class="${cls}" data-day-iso="${escHtml(d.iso)}">
                <span class="emp-day-pill-name">${escHtml(d.shortName)}</span>
                <span class="emp-day-pill-num">${escHtml(d.dayNum || '•')}</span>
            </button>`;
        }).join('');

        html += `
            <div style="font-size: 12px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px; margin-bottom: 8px;">I tuoi giorni di lavoro (${myWorkingDays.length})</div>
            <div id="emp-day-strip" class="emp-day-strip">${dayPillsHtml}</div>
            <div id="emp-day-roster">${buildEmpDayShiftsHtml(dati, selectedDay, currentProfile)}</div>
        `;

        list.innerHTML = html;

        document.getElementById('emp-week-select')?.addEventListener('change', (e) => {
            loadShifts(e.target.value);
        });

        document.querySelectorAll('#emp-day-strip .emp-day-pill').forEach(pill => {
            pill.addEventListener('click', () => {
                const iso = pill.dataset.dayIso;
                const picked = myWorkingDays.find(d => d.iso === iso);
                if (!picked) return;
                activeEmpDayIso = picked.iso;
                document.querySelectorAll('#emp-day-strip .emp-day-pill').forEach(b => {
                    b.classList.toggle('active', b.dataset.dayIso === picked.iso);
                });
                const rosterEl = document.getElementById('emp-day-roster');
                if (rosterEl) {
                    rosterEl.innerHTML = buildEmpDayShiftsHtml(dati, picked, currentProfile);
                }
            });
        });
    } catch(e) {
        console.error(e);
        list.innerHTML = '<div style="color:red; text-align:center;">Errore caricamento turni</div>';
    }
}

window.confermaTurniSettimana = async function(dataLunedi, btnEl) {
    if (!currentProfile || !currentProfile.azienda_id || !dataLunedi) return;
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.textContent = 'Invio conferma...';
        btnEl.style.opacity = '0.7';
    }

    try {
        const nowIso = new Date().toISOString();
        const { error } = await supabaseClient
            .from('conferme_turni')
            .upsert([{
                azienda_id: currentProfile.azienda_id,
                data_lunedi: dataLunedi,
                nome_dipendente: currentProfile.name,
                confermato_il: nowIso
            }], { onConflict: 'azienda_id,data_lunedi,nome_dipendente' });

        if (error) throw error;

        if (window.TurniNotifications && window.TurniNotifications.notifyAdminShiftConfirmed) {
            await window.TurniNotifications.notifyAdminShiftConfirmed({
                aziendaId: currentProfile.azienda_id,
                nomeDipendente: currentProfile.name,
                dataLunedi
            });
        }

        showEmployeeToast('✅ Conferma inviata!', 'Il responsabile ha ricevuto la conferma dei tuoi turni.');
        loadShifts();
    } catch (e) {
        console.error('Errore conferma turni:', e);
        showEmployeeToast('Errore', 'Impossibile inviare la conferma. Riprova.');
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = '✅ Ho visto e confermo questi turni';
            btnEl.style.opacity = '1';
        }
    }
};

function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

// --- TIMBRATORE LOGIC ---
async function checkTimbratoreStatus() {
    try {
        try {
            await supabaseClient.rpc('auto_close_stale_timbrature', { p_max_hours: 14, p_default_shift_hours: 8 });
        } catch (_) {}

        const { data, error } = await supabaseClient
            .from('timbrature')
            .select('*')
            .eq('azienda_id', currentProfile.azienda_id)
            .eq('nome_dipendente', currentProfile.name)
            .order('ingresso', { ascending: false })
            .limit(5);

        if (error) throw error;

        const recentDiv = document.getElementById('recent-timbrature');
        if (data && data.length > 0) {
            recentDiv.innerHTML = data.map(t => {
                const i = new Date(t.ingresso).toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit'});
                const u = t.uscita ? new Date(t.uscita).toLocaleTimeString('it-IT', {hour:'2-digit', minute:'2-digit'}) : '...';
                const autoBadge = t.chiusa_automaticamente ? ' <span style="background:#fef3c7;color:#d97706;padding:1px 5px;border-radius:4px;font-size:10px;">⚠️ Auto</span>' : '';
                return `<div style="padding: 5px 0; border-bottom: 1px solid #e2e8f0; display:flex; justify-content:space-between;">
                    <span>${new Date(t.ingresso).toLocaleDateString('it-IT')}</span>
                    <strong>${i} - ${u}${autoBadge}</strong>
                </div>`;
            }).join('');
        } else {
            recentDiv.innerHTML = 'Nessuna timbratura recente.';
        }

        if (data && data.length > 0 && !data[0].uscita) {
            currentStatus = 'in';
            lastRecordId = data[0].id;
            updateSwipeUI('in');
        } else {
            currentStatus = 'out';
            lastRecordId = null;
            updateSwipeUI('out');
        }
    } catch(e) {
        console.error("Timbrature err", e);
    }
}

function updateSwipeUI(status) {
    const btn = document.getElementById('app-swipe-button');
    const txt = document.getElementById('app-swipe-text');
    const area = document.getElementById('app-swipe-area');
    const statusMsg = document.getElementById('timbratore-status');

    if (status === 'out') {
        btn.style.transform = 'translateX(0)';
        btn.style.background = '#3b82f6';
        area.style.border = '1px solid #e2e8f0';
        txt.textContent = 'Scorri per Entrare';
        statusMsg.textContent = 'Attualmente sei: FUORI';
        statusMsg.style.color = '#64748b';
    } else {
        btn.style.transform = 'translateX(0)';
        btn.style.background = '#f59e0b';
        area.style.border = '1px solid #fde68a';
        txt.textContent = 'Scorri per Uscire';
        statusMsg.textContent = 'Attualmente sei: A LAVORO';
        statusMsg.style.color = '#10b981';
    }
}

function setupSwipe() {
    const area = document.getElementById('app-swipe-area');
    const btn = document.getElementById('app-swipe-button');
    
    let isDragging = false;
    let startX = 0;
    const maxDrag = 250;

    btn.addEventListener('touchstart', e => {
        isDragging = true;
        startX = e.touches[0].clientX - btn.getBoundingClientRect().left;
        btn.style.transition = 'none';
    }, {passive: true});

    document.addEventListener('touchmove', e => {
        if (!isDragging) return;
        let x = e.touches[0].clientX - area.getBoundingClientRect().left - startX;
        if (x < 0) x = 0;
        if (x > maxDrag) x = maxDrag;
        btn.style.transform = `translateX(${x}px)`;
    }, {passive: false});

    document.addEventListener('touchend', async e => {
        if (!isDragging) return;
        isDragging = false;
        btn.style.transition = 'transform 0.3s';
        
        let x = parseFloat(btn.style.transform.replace('translateX(', ''));
        if (x > maxDrag * 0.8) {
            btn.style.transform = `translateX(${maxDrag}px)`;
            await recordTime();
        } else {
            btn.style.transform = 'translateX(0)';
        }
    });

    btn.addEventListener('mousedown', e => {
        isDragging = true;
        startX = e.clientX - btn.getBoundingClientRect().left;
        btn.style.transition = 'none';
    });

    document.addEventListener('mousemove', e => {
        if (!isDragging) return;
        let x = e.clientX - area.getBoundingClientRect().left - startX;
        if (x < 0) x = 0;
        if (x > maxDrag) x = maxDrag;
        btn.style.transform = `translateX(${x}px)`;
    });

    document.addEventListener('mouseup', async e => {
        if (!isDragging) return;
        isDragging = false;
        btn.style.transition = 'transform 0.3s';
        let transformStr = btn.style.transform;
        let x = transformStr ? parseFloat(transformStr.replace('translateX(', '')) : 0;
        if (x > maxDrag * 0.8) {
            btn.style.transform = `translateX(${maxDrag}px)`;
            await recordTime();
        } else {
            btn.style.transform = 'translateX(0)';
        }
    });
}

async function recordTime() {
    const area = document.getElementById('app-swipe-area');
    area.style.pointerEvents = 'none';
    document.getElementById('app-swipe-text').textContent = 'Registrazione...';

    try {
        const now = new Date().toISOString();
        if (currentStatus === 'out') {
            const { data, error } = await supabaseClient.from('timbrature').insert([{
                azienda_id: currentProfile.azienda_id,
                nome_dipendente: currentProfile.name,
                ingresso: now
            }]).select();
            if (error) throw error;
            lastRecordId = data[0].id;
            currentStatus = 'in';
        } else {
            const { error } = await supabaseClient.from('timbrature').update({
                uscita: now
            }).eq('id', lastRecordId).eq('azienda_id', currentProfile.azienda_id).is('uscita', null);
            if (error) throw error;
            lastRecordId = null;
            currentStatus = 'out';
        }
        
        setTimeout(() => {
            updateSwipeUI(currentStatus);
            checkTimbratoreStatus();
            area.style.pointerEvents = 'auto';
        }, 1000);

    } catch (e) {
        console.error(e);
        alert('Errore di registrazione');
        updateSwipeUI(currentStatus);
        area.style.pointerEvents = 'auto';
    }
}

// --- ABSENCES ---
async function submitAbsence(e) {
    e.preventDefault();
    const date = document.getElementById('abs-date').value;
    const type = document.getElementById('abs-type').value;
    const note = document.getElementById('abs-note').value;
    const statusDiv = document.getElementById('abs-status');

    statusDiv.textContent = 'Invio in corso...';
    statusDiv.style.color = '#64748b';

    try {
        const { error } = await supabaseClient.from('assenze_globali').insert([{
            azienda_id: currentProfile.azienda_id,
            nome_dipendente: currentProfile.name,
            data_inizio: date,
            data_fine: date,
            turno_specifico: type,
            motivo: note,
            stato: 'IN ATTESA'
        }]);
        
        if (error) throw error;

        if (window.TurniNotifications && window.TurniNotifications.notifyAdminNewAbsence) {
            window.TurniNotifications.notifyAdminNewAbsence({
                aziendaId: currentProfile.azienda_id,
                nomeDipendente: currentProfile.name,
                dataInizio: date,
                dataFine: date,
                turno: type
            });
        }
        
        statusDiv.textContent = 'Richiesta inviata con successo!';
        statusDiv.style.color = '#10b981';
        document.getElementById('absence-form').reset();
        loadAbsences();
    } catch(e) {
        console.error(e);
        statusDiv.textContent = 'Errore invio richiesta.';
        statusDiv.style.color = '#ef4444';
    }
}

async function loadAbsences() {
    const div = document.getElementById('my-absences');
    try {
        const { data } = await supabaseClient.from('assenze_globali')
            .select('*')
            .eq('azienda_id', currentProfile.azienda_id)
            .ilike('nome_dipendente', currentProfile.name)
            .order('data_inizio', { ascending: false })
            .limit(10);
            
        if (data && data.length > 0) {
            div.innerHTML = data.map(a => {
                let badgeColor = '#f59e0b'; // In attesa
                if (a.stato === 'APPROVATA') badgeColor = '#10b981';
                if (a.stato === 'RIFIUTATA') badgeColor = '#ef4444';

                return `
                <div style="background: #ffffff; padding: 12px; margin-bottom: 8px; border-radius: 8px; border: 1px solid #e2e8f0; display:flex; justify-content: space-between; align-items: center;">
                    <div>
                        <div style="font-weight: 600;">${new Date(a.data_inizio).toLocaleDateString('it-IT')}</div>
                        <div style="font-size: 12px; color: #64748b;">${capitalize(a.turno_specifico)} ${a.motivo ? '- '+a.motivo : ''}</div>
                    </div>
                    <div style="font-size: 10px; padding: 4px 8px; border-radius: 12px; background: ${badgeColor}20; color: ${badgeColor}; font-weight: bold;">
                        ${a.stato}
                    </div>
                </div>
            `}).join('');
        } else {
            div.innerHTML = '<div style="font-size:14px; color:#64748b;">Nessuna richiesta recente.</div>';
        }
    } catch(e) {
        console.error(e);
    }
}

// --- PUSH NOTIFICATIONS ---
const PUBLIC_VAPID_KEY = 'BLAvFrPhZKkFEPt_3FAdMcPFB8aCYoF1TiJ354yaVzVuxHOcq_g6IHECTONm4j4fOBiLX4pwKy1ObLjKAjcYQE4';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/\-/g, '+')
    .replace(/_/g, '/');

  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);

  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function openChangePinModal(firstLogin = false) {
    const modal = document.getElementById('change-pin-modal');
    if (!modal || isBossMode || !currentProfile) return;

    isFirstLoginPinPrompt = Boolean(firstLogin);
    const titleEl = document.getElementById('pin-modal-title');
    const descEl = document.getElementById('pin-modal-desc');
    const currentWrap = document.getElementById('pin-current-wrap');
    const currentInput = document.getElementById('pin-current-input');
    const newInput = document.getElementById('pin-new-input');
    const confirmInput = document.getElementById('pin-confirm-input');
    const errorEl = document.getElementById('pin-modal-error');
    const skipBtn = document.getElementById('pin-skip-btn');
    const saveBtn = document.getElementById('pin-save-btn');

    if (errorEl) {
        errorEl.style.display = 'none';
        errorEl.textContent = '';
    }
    if (currentInput) currentInput.value = '';
    if (newInput) newInput.value = '';
    if (confirmInput) confirmInput.value = '';
    if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Salva nuovo PIN';
    }

    if (isFirstLoginPinPrompt) {
        if (titleEl) titleEl.textContent = 'Personalizza il tuo PIN';
        if (descEl) descEl.textContent = 'È il tuo primo accesso: vuoi scegliere un PIN personale o mantenere quello attuale?';
        if (currentWrap) currentWrap.style.display = sessionLoginPin ? 'none' : 'block';
        if (currentInput) currentInput.required = !sessionLoginPin;
        if (skipBtn) skipBtn.textContent = 'Mantieni il PIN attuale';
    } else {
        if (titleEl) titleEl.textContent = 'Cambia il mio PIN';
        if (descEl) descEl.textContent = 'Inserisci il PIN attuale e scegli il nuovo PIN (almeno 4 caratteri).';
        if (currentWrap) currentWrap.style.display = 'block';
        if (currentInput) currentInput.required = true;
        if (skipBtn) skipBtn.textContent = 'Annulla';
    }

    modal.style.display = 'flex';
}

function closeChangePinModal() {
    const modal = document.getElementById('change-pin-modal');
    if (modal) modal.style.display = 'none';
    isFirstLoginPinPrompt = false;
}

document.addEventListener('DOMContentLoaded', async () => {
    if ('serviceWorker' in navigator) {
        const hadController = Boolean(navigator.serviceWorker.controller);
        let swReloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadController || swReloading) return;
            swReloading = true;
            window.location.reload();
        });
        try {
            const registration = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
            registration.update().catch(() => {});
            document.addEventListener('visibilitychange', () => {
                if (document.visibilityState === 'visible') registration.update().catch(() => {});
            });
            setInterval(() => {
                registration.update().catch(() => {});
            }, 5 * 60 * 1000);
        } catch (err) {
            console.warn('Registrazione ServiceWorker fallita:', err);
        }
    }

    const pushBtn = document.getElementById('push-btn');
    if (pushBtn) {
        pushBtn.addEventListener('click', subscribeToPush);
    }
    checkPushStatus();

    const openChangePinBtn = document.getElementById('btn-open-change-pin');
    if (openChangePinBtn) {
        openChangePinBtn.addEventListener('click', () => openChangePinModal(false));
    }

    const changePinForm = document.getElementById('change-pin-form');
    const pinSkipBtn = document.getElementById('pin-skip-btn');
    if (changePinForm) {
        changePinForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (!currentProfile || isBossMode) return;

            const currentInput = document.getElementById('pin-current-input');
            const newInput = document.getElementById('pin-new-input');
            const confirmInput = document.getElementById('pin-confirm-input');
            const errorEl = document.getElementById('pin-modal-error');
            const saveBtn = document.getElementById('pin-save-btn');

            const oldPin = (isFirstLoginPinPrompt && sessionLoginPin)
                ? sessionLoginPin
                : (currentInput ? currentInput.value.trim() : '');
            const newPin = newInput ? newInput.value.trim() : '';
            const confirmPin = confirmInput ? confirmInput.value.trim() : '';

            const showPinError = (msg) => {
                if (!errorEl) return;
                errorEl.textContent = msg;
                errorEl.style.display = 'block';
            };

            if (!oldPin) return showPinError('Inserisci il PIN attuale.');
            if (newPin.length < 4) return showPinError('Il nuovo PIN deve avere almeno 4 caratteri.');
            if (newPin !== confirmPin) return showPinError('I due nuovi PIN non coincidono.');

            if (errorEl) errorEl.style.display = 'none';
            if (saveBtn) {
                saveBtn.disabled = true;
                saveBtn.textContent = 'Salvataggio...';
            }

            try {
                const { data, error } = await supabaseClient.rpc('change_staff_pin', {
                    p_staff_id: currentProfile.id,
                    p_old_password: oldPin,
                    p_new_password: newPin
                });

                if (error) {
                    showPinError(error.message || 'Errore durante il cambio PIN.');
                    return;
                }
                if (data !== true) {
                    showPinError('PIN attuale non corretto.');
                    return;
                }

                const wasFirst = isFirstLoginPinPrompt;
                sessionLoginPin = newPin;
                currentProfile.pin_cambiato = true;
                allProfiles = allProfiles.map(p => (
                    String(p.id) === String(currentProfile.id)
                        ? Object.assign({}, p, { pin_cambiato: true })
                        : p
                ));
                localStorage.setItem('tc_employee_profiles', JSON.stringify(allProfiles));
                closeChangePinModal();
                showEmployeeToast('✅ PIN aggiornato!', 'Da ora puoi accedere con il tuo nuovo PIN personale.');
                if (wasFirst) maybeShowPushPrompt();
            } catch (err) {
                console.error('Errore cambio PIN:', err);
                showPinError('Errore di connessione. Riprova.');
            } finally {
                if (saveBtn) {
                    saveBtn.disabled = false;
                    saveBtn.textContent = 'Salva nuovo PIN';
                }
            }
        });
    }

    if (pinSkipBtn) {
        pinSkipBtn.addEventListener('click', async () => {
            const wasFirst = isFirstLoginPinPrompt;
            if (wasFirst && currentProfile && sessionLoginPin) {
                try {
                    await supabaseClient.rpc('mark_staff_pin_kept', {
                        p_staff_id: currentProfile.id,
                        p_current_password: sessionLoginPin
                    });
                } catch (_) {}
                currentProfile.pin_cambiato = true;
                allProfiles = allProfiles.map(p => (
                    String(p.id) === String(currentProfile.id)
                        ? Object.assign({}, p, { pin_cambiato: true })
                        : p
                ));
                localStorage.setItem('tc_employee_profiles', JSON.stringify(allProfiles));
            }
            closeChangePinModal();
            if (wasFirst) maybeShowPushPrompt();
        });
    }

    const notifBell = document.getElementById('emp-notif-bell');
    const notifModal = document.getElementById('emp-notif-modal');
    const notifClose = document.getElementById('emp-notif-close');
    const notifMarkRead = document.getElementById('emp-notif-mark-read');

    if (notifBell && notifModal) {
        notifBell.addEventListener('click', () => {
            notifModal.style.display = 'flex';
            loadNotifications();
        });
    }
    if (notifClose && notifModal) {
        notifClose.addEventListener('click', () => {
            notifModal.style.display = 'none';
        });
        notifModal.addEventListener('click', (e) => {
            if (e.target === notifModal) notifModal.style.display = 'none';
        });
    }
    if (notifMarkRead) {
        notifMarkRead.addEventListener('click', markAllNotificationsRead);
    }

    const promptModal = document.getElementById('push-prompt-modal');
    const promptEnable = document.getElementById('push-prompt-enable-btn');
    const promptLater = document.getElementById('push-prompt-later-btn');
    const promptFeedback = document.getElementById('push-prompt-feedback');

    if (promptLater && promptModal) {
        promptLater.addEventListener('click', () => {
            sessionStorage.setItem('tc_push_prompt_dismissed', '1');
            promptModal.style.display = 'none';
        });
    }
    if (promptEnable && promptModal) {
        promptEnable.addEventListener('click', async () => {
            if (promptFeedback) promptFeedback.style.display = 'none';
            const origLabel = promptEnable.textContent;
            promptEnable.disabled = true;
            promptEnable.textContent = 'Attivazione...';
            const res = await subscribeToPush((stepText) => {
                if (promptFeedback) {
                    promptFeedback.style.color = '#64748b';
                    promptFeedback.textContent = stepText;
                    promptFeedback.style.display = 'block';
                }
            });
            promptEnable.disabled = false;
            promptEnable.textContent = origLabel;
            if (res && res.ok) {
                promptModal.style.display = 'none';
            } else if (promptFeedback) {
                promptFeedback.style.color = '#ef4444';
                promptFeedback.textContent = (res && res.error) || 'Tocca "Consenti" nel popup del telefono per ricevere gli avvisi.';
                promptFeedback.style.display = 'block';
            }
        });
    }
});

let empRealtimeChannel = null;
let currentNotifications = [];

function showEmployeeToast(title, message) {
    let toast = document.getElementById('emp-realtime-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'emp-realtime-toast';
        toast.style.cssText = 'position:fixed; top:20px; left:50%; transform:translateX(-50%); background:#1e293b; color:white; padding:14px 18px; border-radius:16px; box-shadow:0 10px 25px rgba(0,0,0,0.25); z-index:9999; width:90%; max-width:360px; transition:opacity 0.3s; font-size:13px;';
        document.body.appendChild(toast);
    }
    toast.innerHTML = `<div style="font-weight:700; margin-bottom:3px;">${title}</div><div style="color:#cbd5e1;">${message}</div>`;
    toast.style.opacity = '1';
    toast.style.display = 'block';
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => { toast.style.display = 'none'; }, 300);
    }, 4500);
}

async function loadNotifications() {
    if (!currentProfile || !currentProfile.azienda_id) return;
    try {
        const destFilter = isBossMode ? ['ADMIN'] : ['TUTTI', currentProfile.name];
        const { data, error } = await supabaseClient
            .from('notifiche')
            .select('*')
            .eq('azienda_id', currentProfile.azienda_id)
            .in('destinatario', destFilter)
            .order('created_at', { ascending: false })
            .limit(25);

        if (error) return;
        currentNotifications = data || [];

        const readIds = JSON.parse(localStorage.getItem('tc_read_notif_ids') || '[]');
        const unreadCount = currentNotifications.filter(n => !n.letto && !readIds.includes(n.id)).length;

        const badge = document.getElementById('emp-notif-badge');
        if (badge) {
            if (unreadCount > 0) {
                badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
                badge.style.display = 'flex';
            } else {
                badge.style.display = 'none';
            }
        }

        const list = document.getElementById('emp-notif-list');
        if (!list) return;

        if (currentNotifications.length === 0) {
            list.innerHTML = '<div style="text-align: center; color: var(--text-light); padding: 30px 10px; font-size: 14px;">Nessuna notifica presente.</div>';
            return;
        }

        list.innerHTML = currentNotifications.map(n => {
            const isRead = n.letto || readIds.includes(n.id);
            const dateStr = new Date(n.created_at).toLocaleString('it-IT', {
                day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
            });
            return `
                <div style="background: ${isRead ? '#f8fafc' : '#eff6ff'}; border: 1px solid ${isRead ? '#e2e8f0' : '#bfdbfe'}; border-radius: 14px; padding: 14px; margin-bottom: 10px;">
                    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                        <strong style="font-size: 14px; color: #0f172a;">${n.titolo}</strong>
                        <span style="font-size: 11px; color: #64748b;">${dateStr}</span>
                    </div>
                    <div style="font-size: 13px; color: #334155; line-height: 1.4;">${n.messaggio}</div>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.warn('Errore caricamento notifiche:', err);
    }
}

async function markAllNotificationsRead() {
    if (!currentProfile || !currentProfile.azienda_id) return;
    const readIds = JSON.parse(localStorage.getItem('tc_read_notif_ids') || '[]');
    currentNotifications.forEach(n => {
        if (!readIds.includes(n.id)) readIds.push(n.id);
    });
    localStorage.setItem('tc_read_notif_ids', JSON.stringify(readIds.slice(-100)));

    // Segna come lette sul DB quelle personali
    const personalUnreadIds = currentNotifications
        .filter(n => n.destinatario === currentProfile.name && !n.letto)
        .map(n => n.id);

    if (personalUnreadIds.length > 0) {
        await supabaseClient
            .from('notifiche')
            .update({ letto: true })
            .in('id', personalUnreadIds);
    }

    loadNotifications();
}

function setupRealtimeChannel() {
    if (!currentProfile || !currentProfile.azienda_id) return;
    if (empRealtimeChannel) {
        supabaseClient.removeChannel(empRealtimeChannel);
    }

    empRealtimeChannel = supabaseClient
        .channel('emp-channel-' + currentProfile.azienda_id)
        .on(
            'postgres_changes',
            {
                event: 'INSERT',
                schema: 'public',
                table: 'notifiche',
                filter: `azienda_id=eq.${currentProfile.azienda_id}`
            },
            (payload) => {
                const n = payload.new;
                if (!n) return;
                const match = isBossMode
                    ? n.destinatario === 'ADMIN'
                    : (n.destinatario === 'TUTTI' || n.destinatario === currentProfile.name);
                if (match) {
                    showEmployeeToast(n.titolo, n.messaggio);
                    if (window.TurniNotifications && window.TurniNotifications.triggerLocalOSNotification) {
                        window.TurniNotifications.triggerLocalOSNotification(n.titolo, n.messaggio);
                    }
                    loadNotifications();
                    if (isBossMode) {
                        if (window.TurniBossOverview && window.TurniBossOverview.renderBossAppViews) {
                            window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                        }
                    } else {
                        loadShifts();
                        loadAbsences();
                    }
                }
            }
        )
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'griglie_turni',
                filter: `azienda_id=eq.${currentProfile.azienda_id}`
            },
            () => {
                if (isBossMode && window.TurniBossOverview) {
                    const anyModalOpen = ['boss-dubbio-modal', 'boss-picker-modal', 'boss-new-week-modal'].some(id => {
                        const m = document.getElementById(id);
                        return m && m.style.display === 'flex';
                    });
                    if (anyModalOpen) return;
                    window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                } else {
                    loadShifts();
                }
            }
        )
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'assenze_globali',
                filter: `azienda_id=eq.${currentProfile.azienda_id}`
            },
            () => {
                if (isBossMode && window.TurniBossOverview) {
                    window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                } else {
                    loadAbsences();
                }
            }
        )
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'conferme_turni',
                filter: `azienda_id=eq.${currentProfile.azienda_id}`
            },
            () => {
                if (isBossMode && window.TurniBossOverview) {
                    window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                } else {
                    loadShifts();
                }
            }
        )
        .on(
            'postgres_changes',
            {
                event: '*',
                schema: 'public',
                table: 'timbrature',
                filter: `azienda_id=eq.${currentProfile.azienda_id}`
            },
            () => {
                if (isBossMode && window.TurniBossOverview) {
                    window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                }
            }
        )
        .subscribe();

    if (!window._saasBossAppSyncBound) {
        window._saasBossAppSyncBound = true;
        let lastBossGridStamp = '';
        const checkSaasBossGridStamp = async () => {
            if (!isBossMode || document.hidden || !currentProfile?.azienda_id) return;
            const anyModalOpen = ['boss-dubbio-modal', 'boss-picker-modal', 'boss-new-week-modal'].some(id => {
                const m = document.getElementById(id);
                return m && m.style.display === 'flex';
            });
            if (anyModalOpen) return;
            try {
                const { data } = await supabaseClient
                    .from('griglie_turni')
                    .select('updated_at, data_lunedi')
                    .eq('azienda_id', currentProfile.azienda_id)
                    .neq('data_lunedi', '1970-01-01')
                    .order('updated_at', { ascending: false })
                    .limit(1)
                    .maybeSingle();
                const stamp = data ? `${data.data_lunedi || ''}|${data.updated_at || ''}` : '';
                if (!lastBossGridStamp) {
                    lastBossGridStamp = stamp;
                    return;
                }
                if (stamp !== lastBossGridStamp) {
                    lastBossGridStamp = stamp;
                    if (window.TurniBossOverview && window.TurniBossOverview.renderBossAppViews) {
                        window.TurniBossOverview.renderBossAppViews(currentProfile.azienda_id);
                    }
                }
            } catch (_) {}
        };
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) checkSaasBossGridStamp();
        });
        setInterval(checkSaasBossGridStamp, 10000);
    }
}

async function maybeShowPushPrompt() {
    const modal = document.getElementById('push-prompt-modal');
    if (!modal || !currentProfile) return;
    if (sessionStorage.getItem('tc_push_prompt_dismissed') === '1') return;

    // Verifica se il modulo push è attivo sull'azienda
    let moduli = { mod_notifiche_push: true };
    if (currentProfile.aziende && currentProfile.aziende.moduli_attivi) {
        moduli = currentProfile.aziende.moduli_attivi;
    }
    if (moduli.mod_notifiche_push === false) return;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    const iosGuide = document.getElementById('push-prompt-ios-guide');
    const enableBtn = document.getElementById('push-prompt-enable-btn');
    const laterBtn = document.getElementById('push-prompt-later-btn');
    const feedback = document.getElementById('push-prompt-feedback');
    if (feedback) feedback.style.display = 'none';

    if (isIOS && !isStandalone) {
        if (iosGuide) iosGuide.style.display = 'block';
        if (enableBtn) enableBtn.style.display = 'none';
        if (laterBtn) laterBtn.textContent = 'Ho capito';
        modal.style.display = 'flex';
        return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if ('Notification' in window && Notification.permission === 'granted') {
        try {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.getSubscription();
            if (sub) return;
        } catch (_) {}
    }
    if ('Notification' in window && Notification.permission === 'denied') return;

    if (iosGuide) iosGuide.style.display = 'none';
    if (enableBtn) enableBtn.style.display = 'block';
    if (laterBtn) laterBtn.textContent = 'Più tardi';
    modal.style.display = 'flex';
}

async function checkPushStatus() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
        const registration = await navigator.serviceWorker.getRegistration('./');
        if (!registration || !registration.active) return;
        const subscription = await registration.pushManager.getSubscription();
        
        const btn = document.getElementById('push-btn');
        const status = document.getElementById('push-status');
        
        if (subscription && Notification.permission === 'granted' && btn && status) {
            btn.textContent = 'Notifiche Attive ✓';
            btn.style.background = '#10b981';
            btn.disabled = true;
            status.textContent = 'Il tuo dispositivo riceverà gli avvisi.';
            status.style.display = 'block';
            status.style.color = '#10b981';
        }
    } catch (_) {}
}

async function subscribeToPush(onStep) {
    const btn = document.getElementById('push-btn');
    const status = document.getElementById('push-status');
    const setStep = (msg) => {
        if (status) {
            status.style.display = 'block';
            status.textContent = msg;
            status.style.color = '#64748b';
        }
        if (typeof onStep === 'function') onStep(msg);
    };
    
    if (btn) {
        btn.textContent = 'Attivazione...';
        btn.disabled = true;
    }
    setStep('1/3 Richiesta permessi...');

    try {
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            throw new Error('Browser non supportato. Su iPhone aggiungi prima l\'app alla schermata Home.');
        }

        if (isBossMode && window.TurniNotifications && window.TurniNotifications.subscribeAdminPush) {
            await window.TurniNotifications.subscribeAdminPush(currentProfile.azienda_id, setStep);
        } else if (window.TurniNotifications && window.TurniNotifications.subscribeEmployeePush) {
            await window.TurniNotifications.subscribeEmployeePush(currentProfile.azienda_id, currentProfile.name, setStep);
        } else {
            throw new Error('Modulo notifiche non caricato. Ricarica l\'app.');
        }

        if (btn) {
            btn.textContent = 'Notifiche Attive ✓';
            btn.style.background = '#10b981';
        }
        if (status) {
            status.textContent = 'Iscrizione completata con successo!';
            status.style.color = '#10b981';
        }
        return { ok: true };
    } catch (e) {
        console.error('Errore Push:', e);
        const errMsg = (e && e.message) ? e.message : 'Devi consentire le notifiche nel popup del browser.';
        if (btn) {
            btn.textContent = 'Riprova';
            btn.disabled = false;
            btn.style.background = '#ef4444';
        }
        if (status) {
            status.textContent = errMsg;
            status.style.color = '#ef4444';
        }
        return { ok: false, error: errMsg };
    }
}

