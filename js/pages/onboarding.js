// TurniCloud · Configuratore & Scheda Cliente Interattiva (Trasversale multi-settore)
(function () {
    const STORAGE_KEY = 'tc_onboarding_draft';
    const FALLBACK_URL = 'https://api.158.180.239.147.sslip.io';
    const FALLBACK_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzkxNDQ4MTcwLCJleHAiOjIxMDY4MDgxNzB9.v6w9RwQBBKxdC0-sN08whXB0NjRbWgy_tCzuX_piuWk';

    function getClient() {
        if (window.getSupabaseClient) {
            const c = window.getSupabaseClient();
            if (c) return c;
        }
        if (typeof supabase !== 'undefined') {
            const url = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.URL) || FALLBACK_URL;
            const key = (window.SUPABASE_CONFIG && window.SUPABASE_CONFIG.ANON_KEY) || FALLBACK_KEY;
            return supabase.createClient(url, key);
        }
        return null;
    }

    const MODULE_DEFS = [
        {
            key: 'mod_notifiche_push',
            title: '📱 App Dipendenti & Notifiche Push',
            desc: 'Turni sul telefono, vista colleghi di reparto, conferma lettura e avvisi push istantanei'
        },
        {
            key: 'mod_timbratore',
            title: '⏱️ Timbratore Digitale (Badge Presenze)',
            desc: 'Timbratura entrata/uscita da tablet o telefono con chiusura automatica dimenticanze'
        },
        {
            key: 'mod_assenze',
            title: '🏖️ Richieste Ferie & Permessi Online',
            desc: 'Invio richieste dallo staff e approvazione rapida con 1 tap dal telefono del Capo'
        },
        {
            key: 'mod_statistiche',
            title: '📊 Statistiche & Carichi di Lavoro',
            desc: 'Riepilogo turni e ore per dipendente e reparto per bilanciare il lavoro'
        },
        {
            key: 'mod_export_payroll',
            title: '📄 PDF, Excel & Report Consulente del Lavoro',
            desc: 'Stampa A4, import/export CSV, ore ordinarie/festive/notturne e costo stimato'
        },
        {
            key: 'mod_clonazione',
            title: '🔄 Copia Settimana Precedente & Archivio',
            desc: 'Clona una settimana già fatta con 1 click e consulta lo storico'
        },
        {
            key: 'mod_compliance_legale',
            title: '⚖️ Controllo Riposo Legale (7° giorno)',
            desc: 'Avviso automatico quando si supera il limite di 6 giorni lavorati consecutivi'
        }
    ];

    const FASCE_OPTIONS = ['mattina', 'pranzo', 'pomeriggio', 'cena', 'notte', 'generale'];

    const SECTOR_PRESETS = [
        {
            id: 'ristorante',
            label: 'Ristorante / Pizzeria',
            icon: '🍽️',
            shifts: [
                { name: 'Cucina pranzo', fascia: 'pranzo' },
                { name: 'Sala pranzo', fascia: 'pranzo' },
                { name: 'Cucina cena', fascia: 'cena' },
                { name: 'Sala cena', fascia: 'cena' }
            ],
            reparti: ['Cucina', 'Sala', 'Bar'],
            scheduleStyle: 'variabili',
            layoutColonne: 2,
            enableTimeTags: true,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: true
            }
        },
        {
            id: 'hotel',
            label: 'Hotel / Albergo',
            icon: '🏨',
            shifts: [
                { name: 'Camere', fascia: 'mattina' },
                { name: 'Cucina pranzo', fascia: 'pranzo' },
                { name: 'Sala pranzo', fascia: 'pranzo' },
                { name: 'Cucina cena', fascia: 'cena' },
                { name: 'Sala cena', fascia: 'cena' }
            ],
            reparti: ['Camere', 'Cucina', 'Sala', 'Reception'],
            scheduleStyle: 'misto',
            layoutColonne: 2,
            enableTimeTags: true,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: true
            }
        },
        {
            id: 'fabbrica',
            label: 'Fabbrica / Produzione',
            icon: '🏭',
            shifts: [
                { name: '1° Turno Mattina 06-14', fascia: 'mattina' },
                { name: '2° Turno Pomeriggio 14-22', fascia: 'pomeriggio' },
                { name: '3° Turno Notte 22-06', fascia: 'notte' }
            ],
            reparti: ['Produzione', 'Controllo Qualità', 'Manutenzione'],
            scheduleStyle: 'rotazione',
            layoutColonne: 1,
            enableTimeTags: false,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: true
            }
        },
        {
            id: 'ufficio',
            label: 'Ufficio / Studio',
            icon: '🏢',
            shifts: [
                { name: 'Mattina 09-13', fascia: 'mattina' },
                { name: 'Pomeriggio 14-18', fascia: 'pomeriggio' }
            ],
            reparti: ['Amministrazione', 'Commerciale', 'Assistenza'],
            scheduleStyle: 'rotazione',
            layoutColonne: 1,
            enableTimeTags: true,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: false
            }
        },
        {
            id: 'negozio',
            label: 'Negozio / Retail',
            icon: '🛍️',
            shifts: [
                { name: 'Apertura 09-13', fascia: 'mattina' },
                { name: 'Pomeriggio 13-17', fascia: 'pomeriggio' },
                { name: 'Chiusura 16-20', fascia: 'cena' }
            ],
            reparti: ['Vendita', 'Cassa', 'Magazzino'],
            scheduleStyle: 'variabili',
            layoutColonne: 1,
            enableTimeTags: true,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: false
            }
        },
        {
            id: 'magazzino',
            label: 'Magazzino / Logistica',
            icon: '📦',
            shifts: [
                { name: 'Turno Mattina 06-14', fascia: 'mattina' },
                { name: 'Turno Pomeriggio 14-22', fascia: 'pomeriggio' }
            ],
            reparti: ['Picking', 'Spedizioni', 'Muletto'],
            scheduleStyle: 'rotazione',
            layoutColonne: 1,
            enableTimeTags: false,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: true,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: true
            }
        },
        {
            id: 'custom',
            label: 'Personalizzato',
            icon: '⚙️',
            shifts: [
                { name: 'Turno 1', fascia: 'mattina' },
                { name: 'Turno 2', fascia: 'pomeriggio' }
            ],
            reparti: ['Generale'],
            scheduleStyle: 'variabili',
            layoutColonne: 2,
            enableTimeTags: true,
            moduli: {
                mod_notifiche_push: true,
                mod_timbratore: false,
                mod_assenze: true,
                mod_statistiche: true,
                mod_export_payroll: true,
                mod_clonazione: true,
                mod_compliance_legale: false
            }
        }
    ];

    function defaultState() {
        const p = SECTOR_PRESETS[0];
        return {
            nome: '',
            referente: '',
            contatto: '',
            numStaff: '',
            sectorId: p.id,
            shifts: p.shifts.map(s => ({ ...s })),
            reparti: p.reparti.slice(),
            scheduleStyle: p.scheduleStyle,
            layoutColonne: p.layoutColonne,
            enableTimeTags: p.enableTimeTags,
            moduli: { ...p.moduli },
            staff: [],
            trial: '30',
            customDate: '',
            notes: ''
        };
    }

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return defaultState();
            const parsed = JSON.parse(raw);
            const base = defaultState();
            return {
                ...base,
                ...parsed,
                moduli: { ...base.moduli, ...(parsed.moduli || {}) },
                shifts: Array.isArray(parsed.shifts) && parsed.shifts.length ? parsed.shifts : base.shifts,
                reparti: Array.isArray(parsed.reparti) && parsed.reparti.length ? parsed.reparti : base.reparti,
                staff: Array.isArray(parsed.staff) ? parsed.staff : []
            };
        } catch (_) {
            return defaultState();
        }
    }

    let state = loadState();
    let currentSession = null;
    const supabaseClient = getClient();

    function saveDraft() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (_) {}
    }

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function showToast(msg) {
        const el = document.getElementById('ob-toast');
        if (!el) return;
        el.textContent = msg;
        el.style.display = 'block';
        clearTimeout(el._timer);
        el._timer = setTimeout(() => { el.style.display = 'none'; }, 2800);
    }

    function genUUID() {
        if (window.crypto && typeof window.crypto.randomUUID === 'function') {
            return window.crypto.randomUUID();
        }
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    function getShiftTemplateForCount(count) {
        if (state.sectorId === 'fabbrica' || state.sectorId === 'magazzino') {
            const pool = [
                { name: '1° Turno Mattina 06-14', fascia: 'mattina' },
                { name: '2° Turno Pomeriggio 14-22', fascia: 'pomeriggio' },
                { name: '3° Turno Notte 22-06', fascia: 'notte' },
                { name: 'Turno Giornata 08-17', fascia: 'generale' },
                { name: 'Straordinario / Sabato', fascia: 'mattina' }
            ];
            return pool.slice(0, count);
        }
        if (state.sectorId === 'ristorante' || state.sectorId === 'hotel') {
            const pool = [
                { name: 'Pranzo', fascia: 'pranzo' },
                { name: 'Cena', fascia: 'cena' },
                { name: 'Camere', fascia: 'mattina' },
                { name: 'Cucina pranzo', fascia: 'pranzo' },
                { name: 'Sala pranzo', fascia: 'pranzo' },
                { name: 'Cucina cena', fascia: 'cena' },
                { name: 'Sala cena', fascia: 'cena' }
            ];
            if (count === 2) return [pool[0], pool[1]];
            if (count === 3) return [pool[2], pool[0], pool[1]];
            if (count === 4) return [pool[3], pool[4], pool[5], pool[6]];
            return [pool[2], pool[3], pool[4], pool[5], pool[6]];
        }
        const pool = [
            { name: 'Turno Mattina', fascia: 'mattina' },
            { name: 'Turno Pomeriggio', fascia: 'pomeriggio' },
            { name: 'Turno Sera', fascia: 'cena' },
            { name: 'Turno Notte', fascia: 'notte' },
            { name: 'Turno Extra', fascia: 'generale' }
        ];
        return pool.slice(0, count);
    }

    function applySectorPreset(sectorId) {
        const preset = SECTOR_PRESETS.find(s => s.id === sectorId);
        if (!preset) return;
        state.sectorId = preset.id;
        state.shifts = preset.shifts.map(s => ({ ...s }));
        state.reparti = preset.reparti.slice();
        state.scheduleStyle = preset.scheduleStyle;
        state.layoutColonne = preset.layoutColonne;
        state.enableTimeTags = preset.enableTimeTags;
        state.moduli = { ...preset.moduli };
        saveDraft();
        renderAll();
    }

    function applyShiftCount(count) {
        const template = getShiftTemplateForCount(count);
        const next = [];
        for (let i = 0; i < count; i++) {
            if (state.shifts[i] && state.shifts[i].name && state.shifts[i].name.trim()) {
                next.push(state.shifts[i]);
            } else {
                next.push(template[i] || { name: `Turno ${i + 1}`, fascia: 'generale' });
            }
        }
        // Se la scelta riguarda il cambio da un preset con nomi molto diversi (es. fabbrica -> 2 o 3), usiamo il template quando l'utente restringe/allarga in modo pulito
        if (next.length === state.shifts.length) {
            state.shifts = template.slice(0, count);
        } else {
            state.shifts = template.slice(0, count);
        }
        saveDraft();
        renderShifts();
        renderShiftCountPills();
        renderPreview();
    }

    function renderSectors() {
        const grid = document.getElementById('ob-sector-grid');
        if (!grid) return;
        grid.innerHTML = SECTOR_PRESETS.map(s => `
            <button type="button" class="sector-btn ${state.sectorId === s.id ? 'active' : ''}" data-sector="${esc(s.id)}">
                <span style="font-size: 18px;">${s.icon}</span>
                <span>${esc(s.label)}</span>
            </button>
        `).join('');

        grid.querySelectorAll('.sector-btn').forEach(btn => {
            btn.addEventListener('click', () => applySectorPreset(btn.dataset.sector));
        });
    }

    function renderShiftCountPills() {
        const count = state.shifts.length;
        document.querySelectorAll('#ob-shift-count-pills .choice-pill').forEach(btn => {
            btn.classList.toggle('active', Number(btn.dataset.shiftCount) === count);
        });
    }

    function renderShifts() {
        const list = document.getElementById('ob-shifts-list');
        if (!list) return;
        list.innerHTML = state.shifts.map((s, idx) => `
            <div class="shift-row" data-idx="${idx}">
                <input type="text" class="input ob-shift-name" value="${esc(s.name)}" placeholder="Nome turno (es. Mattina 06-14)">
                <select class="select ob-shift-fascia">
                    ${FASCE_OPTIONS.map(f => `<option value="${f}" ${s.fascia === f ? 'selected' : ''}>${f}</option>`).join('')}
                </select>
                <button type="button" class="icon-del ob-shift-del" title="Rimuovi">✕</button>
            </div>
        `).join('');

        list.querySelectorAll('.shift-row').forEach(row => {
            const idx = Number(row.dataset.idx);
            row.querySelector('.ob-shift-name')?.addEventListener('input', (e) => {
                state.shifts[idx].name = e.target.value;
                saveDraft();
                renderPreview();
            });
            row.querySelector('.ob-shift-fascia')?.addEventListener('change', (e) => {
                state.shifts[idx].fascia = e.target.value;
                saveDraft();
                renderPreview();
            });
            row.querySelector('.ob-shift-del')?.addEventListener('click', () => {
                if (state.shifts.length <= 1) return showToast('Serve almeno un turno.');
                state.shifts.splice(idx, 1);
                saveDraft();
                renderShifts();
                renderShiftCountPills();
                renderPreview();
            });
        });
    }

    function renderReparti() {
        const list = document.getElementById('ob-reparti-list');
        const staffSelect = document.getElementById('ob-staff-reparto');
        if (list) {
            list.innerHTML = state.reparti.map((r, idx) => `
                <span class="dept-chip">
                    ${esc(r)}
                    <button type="button" class="ob-rep-del" data-idx="${idx}" title="Rimuovi">✕</button>
                </span>
            `).join('');
            list.querySelectorAll('.ob-rep-del').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (state.reparti.length <= 1) return showToast('Serve almeno un reparto.');
                    state.reparti.splice(Number(btn.dataset.idx), 1);
                    saveDraft();
                    renderReparti();
                    renderPreview();
                });
            });
        }
        if (staffSelect) {
            const prev = staffSelect.value;
            staffSelect.innerHTML = state.reparti.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
            if (prev && state.reparti.includes(prev)) staffSelect.value = prev;
        }
    }

    function renderModules() {
        const list = document.getElementById('ob-modules-list');
        if (!list) return;
        list.innerHTML = MODULE_DEFS.map(m => {
            const on = Boolean(state.moduli[m.key]);
            return `
                <label class="mod-item ${on ? 'on' : ''}">
                    <div>
                        <div class="mod-title">${m.title}</div>
                        <div class="mod-desc">${m.desc}</div>
                    </div>
                    <span class="switch">
                        <input type="checkbox" class="ob-mod-toggle" data-key="${m.key}" ${on ? 'checked' : ''}>
                        <span class="slider"></span>
                    </span>
                </label>
            `;
        }).join('');

        list.querySelectorAll('.ob-mod-toggle').forEach(chk => {
            chk.addEventListener('change', (e) => {
                state.moduli[chk.dataset.key] = e.target.checked;
                chk.closest('.mod-item')?.classList.toggle('on', e.target.checked);
                saveDraft();
                renderPreview();
            });
        });
    }

    function renderStaffList() {
        const list = document.getElementById('ob-staff-list');
        if (!list) return;
        if (state.staff.length === 0) {
            list.innerHTML = '<div style="font-size:12.5px; color:#94a3b8; font-style:italic;">Nessun dipendente aggiunto (puoi inserirli anche dopo).</div>';
            return;
        }
        list.innerHTML = state.staff.map((p, idx) => `
            <div class="staff-preview-item">
                <span><strong>${esc(p.name)}</strong> · ${esc(p.reparto)} · ${p.is_fisso ? 'Fisso 🔒' : 'A chiamata'} · PIN: <code>${esc(p.pin)}</code></span>
                <button type="button" class="icon-del ob-staff-del" data-idx="${idx}" style="width:28px; height:28px;">✕</button>
            </div>
        `).join('');
        list.querySelectorAll('.ob-staff-del').forEach(btn => {
            btn.addEventListener('click', () => {
                state.staff.splice(Number(btn.dataset.idx), 1);
                saveDraft();
                renderStaffList();
                renderPreview();
            });
        });
    }

    function renderPreview() {
        const sector = SECTOR_PRESETS.find(s => s.id === state.sectorId) || SECTOR_PRESETS[0];
        const nameEl = document.getElementById('pv-company-name');
        const metaEl = document.getElementById('pv-company-meta');
        if (nameEl) nameEl.textContent = state.nome.trim() || 'Nuova Attività (Anteprima)';
        if (metaEl) {
            const styleMap = {
                variabili: 'Turni variabili settimanali',
                rotazione: 'Rotazione fissa / ciclo',
                misto: 'Misto fissi + a chiamata'
            };
            metaEl.textContent = `${sector.icon} ${sector.label} · ${state.shifts.length} turni · ${state.reparti.length} reparti · ${styleMap[state.scheduleStyle] || ''}`;
        }

        // Mini tabella turni live
        const table = document.getElementById('pv-grid-table');
        if (table) {
            const sampleNames = state.staff.length > 0
                ? state.staff.map(s => s.name)
                : ['Mario', 'Laura', 'Marco', 'Giulia', 'Luca'];
            const days = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
            const thead = `<thead><tr><th style="text-align:left;">Turno</th>${days.map(d => `<th>${d}</th>`).join('')}</tr></thead>`;
            const tbody = state.shifts.map((sh, rIdx) => {
                const cells = days.map((_, cIdx) => {
                    const p1 = sampleNames[(rIdx + cIdx) % sampleNames.length];
                    const p2 = sampleNames[(rIdx + cIdx + 2) % sampleNames.length];
                    const tag = state.enableTimeTags ? ` <span style="opacity:.75;">${sh.fascia === 'notte' ? '22-06' : (sh.fascia === 'cena' ? '18-23' : '08-14')}</span>` : '';
                    const chipCls = rIdx % 3 === 1 ? 'mini-chip alt' : (rIdx % 3 === 2 ? 'mini-chip warn' : 'mini-chip');
                    if ((rIdx + cIdx) % 4 === 3) {
                        return `<td><span class="${chipCls}">${esc(p1)}${tag}</span></td>`;
                    }
                    return `<td><span class="${chipCls}">${esc(p1)}</span><span class="mini-chip">${esc(p2)}</span></td>`;
                }).join('');
                return `<tr><td class="shift-label-cell">${esc(sh.name || `Turno ${rIdx + 1}`)}<div style="font-size:9.5px; color:#64748b; font-weight:600;">${esc(sh.fascia)}</div></td>${cells}</tr>`;
            }).join('');
            table.innerHTML = `${thead}<tbody>${tbody}</tbody>`;
        }

        // Contatore moduli
        const activeCount = MODULE_DEFS.filter(m => state.moduli[m.key]).length;
        const counter = document.getElementById('ob-mod-counter');
        if (counter) counter.textContent = `${activeCount} / ${MODULE_DEFS.length} attivi`;

        // Anteprima toolbar PC
        const pcEl = document.getElementById('pv-pc-features');
        if (pcEl) {
            const pcItems = [
                { label: '📅 Griglia Drag&Drop', on: true },
                { label: '🚀 Pubblica App', on: state.moduli.mod_notifiche_push },
                { label: '⏱️ Presenze & Report', on: state.moduli.mod_timbratore },
                { label: '📊 Statistiche', on: state.moduli.mod_statistiche },
                { label: '📄 PDF / CSV Consulente', on: state.moduli.mod_export_payroll },
                { label: '🔄 Copia Settimana', on: state.moduli.mod_clonazione },
                { label: '⚖️ Avviso 7° Giorno', on: state.moduli.mod_compliance_legale }
            ];
            pcEl.innerHTML = pcItems.map(i => `<span class="feat-pill ${i.on ? 'active' : ''}">${i.label}</span>`).join('');
        }

        // Anteprima tab App Mobile
        const mobEl = document.getElementById('pv-mobile-tabs');
        if (mobEl) {
            const mobItems = [
                { label: '📅 Turni + Colleghi', on: state.moduli.mod_notifiche_push },
                { label: '⏱️ Timbratore', on: state.moduli.mod_timbratore },
                { label: '🏖️ Richieste', on: state.moduli.mod_assenze },
                { label: '✅ Conferme Push', on: state.moduli.mod_notifiche_push },
                { label: '👤 Profilo & PIN', on: true }
            ];
            mobEl.innerHTML = mobItems.map(i => `<span class="feat-pill ${i.on ? 'active' : ''}">${i.label}</span>`).join('');
        }
    }

    function syncInputsFromState() {
        document.getElementById('ob-nome').value = state.nome;
        document.getElementById('ob-referente').value = state.referente;
        document.getElementById('ob-contatto').value = state.contatto;
        document.getElementById('ob-num-staff').value = state.numStaff;
        document.getElementById('ob-schedule-style').value = state.scheduleStyle;
        document.getElementById('ob-layout-cols').value = String(state.layoutColonne);
        document.getElementById('ob-enable-time-tags').checked = Boolean(state.enableTimeTags);
        document.getElementById('ob-time-tags-wrap')?.classList.toggle('on', Boolean(state.enableTimeTags));
        document.getElementById('ob-trial').value = state.trial;
        document.getElementById('ob-custom-date').value = state.customDate;
        document.getElementById('ob-custom-date-wrap').style.display = state.trial === 'custom' ? 'block' : 'none';
        document.getElementById('ob-notes').value = state.notes;
    }

    function renderAll() {
        syncInputsFromState();
        renderSectors();
        renderShiftCountPills();
        renderShifts();
        renderReparti();
        renderModules();
        renderStaffList();
        renderPreview();
    }

    function getTrialDateIso() {
        if (state.trial === 'none') return null;
        if (state.trial === 'custom') return state.customDate || null;
        const days = parseInt(state.trial, 10);
        if (!days) return null;
        const d = new Date();
        d.setDate(d.getDate() + days);
        return d.toISOString().split('T')[0];
    }

    function buildSummaryText() {
        const sector = SECTOR_PRESETS.find(s => s.id === state.sectorId) || SECTOR_PRESETS[0];
        const enabledMods = MODULE_DEFS.filter(m => state.moduli[m.key]).map(m => `- ${m.title}`).join('\n') || '- Nessuno';
        const shiftsTxt = state.shifts.map(s => `- ${s.name} (${s.fascia})`).join('\n');
        const repartiTxt = state.reparti.join(', ');
        const staffTxt = state.staff.length
            ? state.staff.map(p => `- ${p.name} (${p.reparto}, ${p.is_fisso ? 'Fisso' : 'A chiamata'})`).join('\n')
            : '- Da inserire';
        const trialTxt = state.trial === 'none'
            ? 'Nessuna scadenza'
            : (state.trial === 'custom' ? (state.customDate || 'Da definire') : `${state.trial} giorni gratis (fino al ${getTrialDateIso()})`);

        return [
            `📋 SCHEDA CONFIGURAZIONE TURNICLOUD`,
            `Attività: ${state.nome || 'Da definire'}`,
            `Settore: ${sector.icon} ${sector.label}`,
            `Referente: ${state.referente || '-'}`,
            `Contatto: ${state.contatto || '-'}`,
            `Dipendenti stimati: ${state.numStaff || '-'}`,
            ``,
            `⏰ TURNI (${state.shifts.length}):`,
            shiftsTxt,
            `Reparti: ${repartiTxt}`,
            `Orario personalizzato per persona: ${state.enableTimeTags ? 'Sì' : 'No'}`,
            `Layout griglia: ${state.layoutColonne} colonn${state.layoutColonne === 1 ? 'a' : 'e'}`,
            ``,
            `✅ MODULI ATTIVI:`,
            enabledMods,
            ``,
            `👥 STAFF INIZIALE:`,
            staffTxt,
            ``,
            `📅 PROVA / SCADENZA: ${trialTxt}`,
            state.notes ? `\n📝 APPUNTI:\n${state.notes}` : ''
        ].filter(line => line !== null).join('\n');
    }

    function buildPrintSheet() {
        const sheet = document.getElementById('print-sheet');
        if (!sheet) return;
        const sector = SECTOR_PRESETS.find(s => s.id === state.sectorId) || SECTOR_PRESETS[0];
        const today = new Date().toLocaleDateString('it-IT');
        sheet.innerHTML = `
            <h1>Scheda Configurazione TurniCloud</h1>
            <div style="color:#64748b; margin-bottom:14px;">Compilata il ${today} · Settore: ${esc(sector.icon + ' ' + sector.label)}</div>
            <table>
                <tr><th>Attività</th><td>${esc(state.nome || '—')}</td><th>Referente</th><td>${esc(state.referente || '—')}</td></tr>
                <tr><th>Contatto</th><td>${esc(state.contatto || '—')}</td><th>Dipendenti stimati</th><td>${esc(state.numStaff || '—')}</td></tr>
                <tr><th>Prova / Scadenza</th><td>${esc(getTrialDateIso() || 'Nessuna scadenza')}</td><th>Layout griglia</th><td>${state.layoutColonne} colonn${state.layoutColonne === 1 ? 'a' : 'e'} · Tag orari: ${state.enableTimeTags ? 'Sì' : 'No'}</td></tr>
            </table>
            <h2>Turni & Reparti</h2>
            <p><strong>Reparti:</strong> ${esc(state.reparti.join(', '))}</p>
            <table>
                <thead><tr><th>Turno</th><th>Fascia</th></tr></thead>
                <tbody>${state.shifts.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.fascia)}</td></tr>`).join('')}</tbody>
            </table>
            <h2>Moduli & Funzionalità</h2>
            <table>
                <thead><tr><th>Modulo</th><th>Stato</th></tr></thead>
                <tbody>${MODULE_DEFS.map(m => `<tr><td>${esc(m.title)}</td><td><strong>${state.moduli[m.key] ? '✅ Attivo' : '— Disattivo'}</strong></td></tr>`).join('')}</tbody>
            </table>
            ${state.staff.length ? `<h2>Prime Persone Inserite</h2><ul>${state.staff.map(p => `<li><strong>${esc(p.name)}</strong> (${esc(p.reparto)} · ${p.is_fisso ? 'Fisso' : 'A chiamata'})</li>`).join('')}</ul>` : ''}
            <h2>Appunti del Colloquio</h2>
            <p style="white-space: pre-wrap;">${esc(state.notes || 'Nessun appunto aggiuntivo.')}</p>
        `;
    }

    function updateAuthUI() {
        const pill = document.getElementById('ob-auth-pill');
        const btn = document.getElementById('ob-btn-open-login');
        if (!pill || !btn) return;
        if (currentSession && currentSession.user) {
            pill.classList.add('connected');
            pill.textContent = `🟢 ${currentSession.user.email}`;
            btn.textContent = 'Cambia account';
        } else {
            pill.classList.remove('connected');
            pill.textContent = '🧪 Modalità Prova / Demo';
            btn.textContent = '🔐 Accedi';
        }
    }

    async function refreshSession() {
        if (!supabaseClient) return;
        try {
            const { data } = await supabaseClient.auth.getSession();
            currentSession = data && data.session ? data.session : null;
        } catch (_) {
            currentSession = null;
        }
        updateAuthUI();
    }

    async function createRealEnvironment() {
        if (!state.nome.trim()) {
            showToast('Inserisci prima il Nome dell\'attività!');
            document.getElementById('ob-nome')?.focus();
            return;
        }
        const validShifts = state.shifts.filter(s => s.name && s.name.trim());
        if (validShifts.length === 0 || state.reparti.length === 0) {
            showToast('Inserisci almeno un turno e un reparto.');
            return;
        }

        if (!supabaseClient) {
            showToast('Supabase non disponibile.');
            return;
        }
        await refreshSession();
        if (!currentSession || !currentSession.user) {
            document.getElementById('ob-login-modal').style.display = 'flex';
            return;
        }

        const btn = document.getElementById('ob-btn-create');
        btn.disabled = true;
        btn.textContent = 'Creazione ambiente in corso...';

        try {
            const aziendaId = genUUID();
            const scadenza = getTrialDateIso();
            const azPayload = {
                id: aziendaId,
                nome_ristorante: state.nome.trim(),
                owner_id: currentSession.user.id,
                moduli_attivi: { ...state.moduli }
            };
            if (scadenza) azPayload.scadenza_abbonamento = scadenza;

            let { error: azErr } = await supabaseClient.from('aziende').insert(azPayload);
            if (azErr && azErr.message && azErr.message.includes('scadenza_abbonamento')) {
                delete azPayload.scadenza_abbonamento;
                const retry = await supabaseClient.from('aziende').insert(azPayload);
                azErr = retry.error;
            }
            if (azErr) throw new Error('Errore creazione azienda: ' + azErr.message);

            const { error: profErr } = await supabaseClient
                .from('profili')
                .upsert({ id: currentSession.user.id, azienda_id: aziendaId }, { onConflict: 'id,azienda_id' });
            if (profErr) throw new Error('Errore collegamento profilo: ' + profErr.message);

            const newTurni = [];
            const newFasce = {};
            validShifts.forEach(s => {
                const name = s.name.trim();
                newTurni.push(name);
                newFasce[name.toLowerCase().replace(/\s+/g, '_')] = s.fascia || 'generale';
            });

            const configData = {
                turni: newTurni,
                fasceOrarie: newFasce,
                repartiAzienda: state.reparti.slice(),
                layoutColonne: Number(state.layoutColonne) || 2,
                enableTimeTags: Boolean(state.enableTimeTags)
            };

            const { error: confErr } = await supabaseClient.from('griglie_turni').insert({
                azienda_id: aziendaId,
                data_lunedi: '1970-01-01',
                dati_griglia: configData,
                updated_at: new Date().toISOString(),
                stato: 'config'
            });
            if (confErr) throw new Error('Errore salvataggio configurazione turni: ' + confErr.message);

            if (state.staff.length > 0) {
                const staffPayload = state.staff.map(p => ({
                    azienda_id: aziendaId,
                    name: p.name.trim(),
                    reparto: p.reparto,
                    maxshifts: 5,
                    is_fisso: Boolean(p.is_fisso),
                    fa_camere: false,
                    password: (p.pin || '1234').trim(),
                    pin_cambiato: false
                }));
                const { error: stErr } = await supabaseClient.from('staff').insert(staffPayload);
                if (stErr) console.warn('Avviso inserimento staff iniziale:', stErr);
            }

            const box = document.getElementById('ob-success-box');
            const details = document.getElementById('ob-success-details');
            const links = document.getElementById('ob-success-links');
            if (box && details && links) {
                details.innerHTML = `<strong>${esc(state.nome)}</strong> è attiva con <strong>${newTurni.length} turni</strong>, <strong>${state.reparti.length} reparti</strong> e <strong>${state.staff.length} dipendenti</strong> iniziali.<br>ID: <code>${esc(aziendaId)}</code>`;
                links.innerHTML = `
                    <a href="index.html">📅 Apri Griglia Turni</a>
                    <a href="app_dipendente.html" target="_blank" style="background:#2563eb;">📱 Apri App Dipendenti</a>
                    ${state.moduli.mod_timbratore ? `<a href="timbratore.html?id=${encodeURIComponent(aziendaId)}" target="_blank" style="background:#4f46e5;">⏱️ Link Timbratore</a>` : ''}
                `;
                box.style.display = 'block';
                box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            showToast('🎉 Ambiente creato su TurniCloud!');
        } catch (err) {
            console.error(err);
            alert(err.message || 'Errore durante la creazione dell\'ambiente.');
        } finally {
            btn.disabled = false;
            btn.textContent = '🚀 Crea Ambiente Reale su TurniCloud';
        }
    }

    function bindEvents() {
        document.getElementById('ob-nome')?.addEventListener('input', (e) => {
            state.nome = e.target.value; saveDraft(); renderPreview();
        });
        document.getElementById('ob-referente')?.addEventListener('input', (e) => {
            state.referente = e.target.value; saveDraft();
        });
        document.getElementById('ob-contatto')?.addEventListener('input', (e) => {
            state.contatto = e.target.value; saveDraft();
        });
        document.getElementById('ob-num-staff')?.addEventListener('input', (e) => {
            state.numStaff = e.target.value; saveDraft();
        });
        document.getElementById('ob-schedule-style')?.addEventListener('change', (e) => {
            state.scheduleStyle = e.target.value; saveDraft(); renderPreview();
        });
        document.getElementById('ob-layout-cols')?.addEventListener('change', (e) => {
            state.layoutColonne = Number(e.target.value) || 2; saveDraft(); renderPreview();
        });
        document.getElementById('ob-enable-time-tags')?.addEventListener('change', (e) => {
            state.enableTimeTags = e.target.checked;
            document.getElementById('ob-time-tags-wrap')?.classList.toggle('on', e.target.checked);
            saveDraft();
            renderPreview();
        });
        document.getElementById('ob-trial')?.addEventListener('change', (e) => {
            state.trial = e.target.value;
            document.getElementById('ob-custom-date-wrap').style.display = state.trial === 'custom' ? 'block' : 'none';
            saveDraft();
        });
        document.getElementById('ob-custom-date')?.addEventListener('change', (e) => {
            state.customDate = e.target.value; saveDraft();
        });
        document.getElementById('ob-notes')?.addEventListener('input', (e) => {
            state.notes = e.target.value; saveDraft();
        });

        document.querySelectorAll('#ob-shift-count-pills .choice-pill').forEach(btn => {
            btn.addEventListener('click', () => applyShiftCount(Number(btn.dataset.shiftCount)));
        });

        document.getElementById('ob-add-shift')?.addEventListener('click', () => {
            state.shifts.push({ name: `Turno ${state.shifts.length + 1}`, fascia: 'generale' });
            saveDraft();
            renderShifts();
            renderShiftCountPills();
            renderPreview();
        });

        const addReparto = () => {
            const inp = document.getElementById('ob-new-reparto');
            const val = (inp ? inp.value : '').trim();
            if (!val) return;
            if (!state.reparti.some(r => r.toLowerCase() === val.toLowerCase())) {
                state.reparti.push(val);
            }
            if (inp) inp.value = '';
            saveDraft();
            renderReparti();
            renderPreview();
        };
        document.getElementById('ob-add-reparto')?.addEventListener('click', addReparto);
        document.getElementById('ob-new-reparto')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); addReparto(); }
        });

        const addStaff = () => {
            const nameInp = document.getElementById('ob-staff-name');
            const repSel = document.getElementById('ob-staff-reparto');
            const conSel = document.getElementById('ob-staff-contratto');
            const pinInp = document.getElementById('ob-staff-pin');
            const name = (nameInp ? nameInp.value : '').trim();
            if (!name) return showToast('Inserisci il nome del dipendente.');
            state.staff.push({
                name,
                reparto: repSel ? repSel.value : (state.reparti[0] || 'Generale'),
                is_fisso: conSel ? conSel.value === 'fisso' : false,
                pin: (pinInp && pinInp.value.trim()) ? pinInp.value.trim() : '1234'
            });
            if (nameInp) nameInp.value = '';
            saveDraft();
            renderStaffList();
            renderPreview();
        };
        document.getElementById('ob-add-staff')?.addEventListener('click', addStaff);
        document.getElementById('ob-staff-name')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); addStaff(); }
        });

        document.getElementById('ob-btn-create')?.addEventListener('click', createRealEnvironment);

        document.getElementById('ob-btn-copy')?.addEventListener('click', async () => {
            const txt = buildSummaryText();
            try {
                await navigator.clipboard.writeText(txt);
                showToast('📋 Scheda copiata! Incollala su WhatsApp o Note.');
            } catch (_) {
                prompt('Copia la scheda:', txt);
            }
        });

        document.getElementById('ob-btn-print')?.addEventListener('click', () => {
            buildPrintSheet();
            window.print();
        });

        document.getElementById('ob-btn-reset')?.addEventListener('click', () => {
            if (!confirm('Vuoi azzerare il modulo e ricominciare da capo?')) return;
            state = defaultState();
            localStorage.removeItem(STORAGE_KEY);
            document.getElementById('ob-success-box').style.display = 'none';
            renderAll();
            showToast('Modulo azzerato.');
        });

        // Login modal
        document.getElementById('ob-btn-open-login')?.addEventListener('click', () => {
            document.getElementById('ob-login-err').style.display = 'none';
            document.getElementById('ob-login-modal').style.display = 'flex';
        });
        document.getElementById('ob-login-cancel')?.addEventListener('click', () => {
            document.getElementById('ob-login-modal').style.display = 'none';
        });
        document.getElementById('ob-login-submit')?.addEventListener('click', async () => {
            const email = document.getElementById('ob-login-email').value.trim();
            const password = document.getElementById('ob-login-pass').value;
            const errEl = document.getElementById('ob-login-err');
            if (!email || !password) {
                errEl.textContent = 'Inserisci email e password.';
                errEl.style.display = 'block';
                return;
            }
            const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
            if (error) {
                errEl.textContent = error.message || 'Credenziali non valide.';
                errEl.style.display = 'block';
                return;
            }
            currentSession = data.session;
            updateAuthUI();
            document.getElementById('ob-login-modal').style.display = 'none';
            showToast('🟢 Connesso! Ora puoi creare l\'ambiente reale.');
        });
    }

    // Esposto per test rapidi
    window.TurniOnboarding = { buildSummaryText, getState: () => state };

    function initSiteLastModified(extraAssetUrl) {
        const targets = document.querySelectorAll('.site-last-modified');
        if (!targets.length) return;

        const formatDate = (date) => {
            if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
            const pad = (n) => String(n).padStart(2, '0');
            return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
        };

        const render = (date) => {
            const formatted = formatDate(date);
            if (!formatted) return;
            targets.forEach(el => {
                el.textContent = `Ultima modifica: ${formatted}`;
            });
        };

        let latest = document.lastModified ? new Date(document.lastModified) : null;
        if (latest && !Number.isNaN(latest.getTime())) {
            render(latest);
        }

        if (extraAssetUrl && window.location.protocol.startsWith('http')) {
            fetch(extraAssetUrl, { method: 'HEAD' })
                .then(res => {
                    const lm = res.headers.get('last-modified');
                    if (!lm) return;
                    const d = new Date(lm);
                    if (!Number.isNaN(d.getTime()) && (!latest || d.getTime() > latest.getTime())) {
                        latest = d;
                        render(latest);
                    }
                })
                .catch(() => {});
        }
    }

    document.addEventListener('DOMContentLoaded', async () => {
        initSiteLastModified('./js/pages/onboarding.js?v=3');
        renderAll();
        bindEvents();
        await refreshSession();
    });
})();
