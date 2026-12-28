// Modulo Capo + Editor Turni Mobile Dinamico integrato in app_dipendente.html
import { getSupabaseClient } from '../config.js';

const NOMI_GIORNI_BASE = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];

let activeAziendaId = null;
let activeWeekDate = null;
let activeBossDayIso = null;
let activeCompanyConfig = null;
let bossStaffCache = [];
let bossAbsencesCache = [];
let activeSelectedGrid = null;
let activeSelectedDay = null;
let missingNamesCache = [];
let toastCallback = null;
let pendingDubbioCtx = null;
let pickerCtx = null;
let lastPublishedSnapshotByWeek = {};

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function slugShift(label) {
    return String(label || '').trim().toLowerCase().replace(/\s+/g, '_');
}

function notify(title, msg) {
    if (typeof toastCallback === 'function') {
        toastCallback(title, msg);
    }
}

function isTimeTagsEnabled() {
    if (activeCompanyConfig && activeCompanyConfig.enableTimeTags !== undefined) {
        return Boolean(activeCompanyConfig.enableTimeTags);
    }
    return true;
}

function getFasciaForShift(shiftKeyOrLabel) {
    const slug = slugShift(shiftKeyOrLabel);
    const map = (activeCompanyConfig && activeCompanyConfig.fasceOrarie) || {};
    if (map[slug]) return String(map[slug]).trim().toLowerCase();
    for (const [k, v] of Object.entries(map)) {
        if (slugShift(k) === slug) return String(v).trim().toLowerCase();
    }
    if (slug.includes('mattin') || slug.includes('camere')) return 'mattina';
    if (slug.includes('pranzo')) return 'pranzo';
    if (slug.includes('pomer')) return 'pomeriggio';
    if (slug.includes('cena') || slug.includes('sera')) return 'cena';
    if (slug.includes('notte')) return 'notte';
    return 'generale';
}

function getFasciaColor(fascia) {
    switch (String(fascia || '').toLowerCase()) {
        case 'mattina': return '#0284c7';
        case 'pranzo': return '#ea580c';
        case 'pomeriggio': return '#2563eb';
        case 'cena': return '#7c3aed';
        case 'notte': return '#0f172a';
        default: return '#475569';
    }
}

function getFasciaIcon(fascia, shiftName = '') {
    const lower = String(shiftName || '').toLowerCase();
    if (lower.includes('camere')) return '🛏️';
    if (lower.includes('cucina')) return '👨‍🍳';
    if (lower.includes('sala')) return '🍽️';
    switch (String(fascia || '').toLowerCase()) {
        case 'mattina': return '🌅';
        case 'pranzo': return '☀️';
        case 'pomeriggio': return '🌤️';
        case 'cena': return '🌙';
        case 'notte': return '🌃';
        default: return '🕒';
    }
}

function formatWeekTitleFromMonday(mondayIso) {
    const parts = String(mondayIso || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return '';
    const start = new Date(parts[0], parts[1] - 1, parts[2]);
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    return `TURNI DAL ${start.getDate()}/${start.getMonth() + 1} AL ${end.getDate()}/${end.getMonth() + 1}`;
}

function getNextMondayIso(fromMondayIso) {
    let base = null;
    if (fromMondayIso) {
        const p = String(fromMondayIso).split('-').map(Number);
        if (p.length === 3 && !p.some(isNaN)) {
            base = new Date(p[0], p[1] - 1, p[2]);
            base.setDate(base.getDate() + 7);
        }
    }
    if (!base) {
        const now = new Date();
        const dow = now.getDay();
        const diff = now.getDate() - dow + (dow === 0 ? -6 : 1) + 7;
        base = new Date(now.getFullYear(), now.getMonth(), diff);
    }
    return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, '0')}-${String(base.getDate()).padStart(2, '0')}`;
}

function buildWeekDays(mondayIso) {
    const parts = String(mondayIso || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return [];
    const base = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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

function buildEmployeeShiftSignatures(gridData) {
    const map = new Map();
    for (const [key, people] of Object.entries(gridData || {})) {
        if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
        const keyNorm = key.toLowerCase();
        people.forEach(p => {
            if (!p || !p.name) return;
            const displayName = String(p.name).trim();
            if (!displayName) return;
            const nameKey = displayName.toLowerCase();
            if (!map.has(nameKey)) map.set(nameKey, { displayName, shifts: [] });
            map.get(nameKey).shifts.push(`${keyNorm}|${Boolean(p.inDubbio)}|${String(p.timeTag || '').trim()}`);
        });
    }
    const sigs = new Map();
    map.forEach((val, nameKey) => {
        sigs.set(nameKey, {
            displayName: val.displayName,
            signature: val.shifts.slice().sort().join(';;')
        });
    });
    return sigs;
}

function computeChangedEmployees(oldGrid, newGrid) {
    const oldSigs = buildEmployeeShiftSignatures(oldGrid);
    const newSigs = buildEmployeeShiftSignatures(newGrid);
    const allKeys = new Set([...oldSigs.keys(), ...newSigs.keys()]);
    const changed = [];
    allKeys.forEach(k => {
        const oldEntry = oldSigs.get(k);
        const newEntry = newSigs.get(k);
        if ((oldEntry ? oldEntry.signature : '') !== (newEntry ? newEntry.signature : '')) {
            changed.push((newEntry && newEntry.displayName) || (oldEntry && oldEntry.displayName));
        }
    });
    return changed.filter(Boolean).sort((a, b) => a.localeCompare(b, 'it'));
}

function computeWeeklyStaffCounts(datiGriglia, staffList) {
    const shiftCounts = new Map();
    const daysMap = new Map();
    const staffMap = new Map();
    (staffList || []).forEach(s => {
        if (s && s.name) staffMap.set(String(s.name).trim().toLowerCase(), s);
    });

    for (const [key, people] of Object.entries(datiGriglia || {})) {
        if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
        const parts = key.toLowerCase().split('-');
        const dayKey = parts[0] || '';
        const shiftSlug = parts.slice(1).join('_');
        people.forEach(p => {
            if (!p || !p.name) return;
            const nameKey = String(p.name).trim().toLowerCase();
            if (!nameKey) return;
            if (!daysMap.has(nameKey)) daysMap.set(nameKey, new Set());
            daysMap.get(nameKey).add(dayKey);

            const st = staffMap.get(nameKey);
            const grp = st && (st.reparto || st.group) ? String(st.reparto || st.group).trim().toLowerCase() : '';
            if (shiftSlug.includes('camere') && grp !== 'camere') return;
            shiftCounts.set(nameKey, (shiftCounts.get(nameKey) || 0) + 1);
        });
    }
    return { shiftCounts, daysMap };
}

function isStaffAbsentOnShift(personName, dayIso, shiftSlug) {
    if (!personName || !dayIso) return null;
    const nameLower = String(personName).trim().toLowerCase();
    const slugLower = String(shiftSlug || '').toLowerCase();
    const fascia = getFasciaForShift(slugLower);
    for (const a of (bossAbsencesCache || [])) {
        if (!a || !a.nome_dipendente) continue;
        if (String(a.stato || '').toUpperCase() === 'RIFIUTATA') continue;
        if (String(a.nome_dipendente).trim().toLowerCase() !== nameLower) continue;
        const start = String(a.data_inizio || '').split('T')[0];
        const end = String(a.data_fine || start).split('T')[0];
        if (!start || dayIso < start || dayIso > end) continue;
        const spec = String(a.turno_specifico || 'TUTTI').trim().toLowerCase();
        if (spec === 'tutti' || spec === 'tutto_il_giorno' || spec === 'tutto il giorno' || spec === slugLower || (fascia && spec === fascia)) {
            return a;
        }
    }
    return null;
}

function findSameFasciaConflict(datiGriglia, dayKey, shiftSlug, personName) {
    const fascia = getFasciaForShift(shiftSlug);
    if (!fascia || fascia === 'generale') return null;
    const nameLower = String(personName || '').trim().toLowerCase();
    const prefix = `${String(dayKey || '').toLowerCase()}-`;
    for (const [key, people] of Object.entries(datiGriglia || {})) {
        if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
        const keyLower = key.toLowerCase();
        if (!keyLower.startsWith(prefix)) continue;
        const otherShift = keyLower.slice(prefix.length);
        if (otherShift === String(shiftSlug || '').toLowerCase()) continue;
        if (getFasciaForShift(otherShift) !== fascia) continue;
        if (people.some(p => p && p.name && String(p.name).trim().toLowerCase() === nameLower)) {
            return otherShift.replace(/_/g, ' ');
        }
    }
    return null;
}

function getConfiguredShiftsList(datiGriglia, dayKey) {
    const configured = (activeCompanyConfig && Array.isArray(activeCompanyConfig.turni) && activeCompanyConfig.turni.length > 0)
        ? activeCompanyConfig.turni.slice()
        : ['Mattina', 'Pranzo', 'Cena'];

    const list = [];
    const seen = new Set();
    configured.forEach(name => {
        const cleanName = String(name || '').trim();
        if (!cleanName) return;
        const slug = slugShift(cleanName);
        if (seen.has(slug)) return;
        seen.add(slug);
        list.push({
            label: cleanName,
            slug,
            fascia: getFasciaForShift(slug)
        });
    });

    // Eventuali turni extra presenti nella griglia per questo giorno
    const prefix = `${String(dayKey || '').toLowerCase()}-`;
    Object.keys(datiGriglia || {}).forEach(k => {
        if (k.startsWith('_metadata')) return;
        const kl = k.toLowerCase();
        if (!kl.startsWith(prefix)) return;
        const extraSlug = kl.slice(prefix.length);
        if (!extraSlug || seen.has(extraSlug)) return;
        seen.add(extraSlug);
        list.push({
            label: capitalize(extraSlug.replace(/_/g, ' ')),
            slug: extraSlug,
            fascia: getFasciaForShift(extraSlug)
        });
    });

    return list;
}

function getCompanyReparti() {
    if (activeCompanyConfig && Array.isArray(activeCompanyConfig.repartiAzienda) && activeCompanyConfig.repartiAzienda.length > 0) {
        return activeCompanyConfig.repartiAzienda.map(r => String(r).trim()).filter(Boolean);
    }
    const derived = new Set();
    (bossStaffCache || []).forEach(s => {
        const grp = String(s.reparto || s.group || '').trim();
        if (grp) derived.add(grp);
    });
    return Array.from(derived).sort((a, b) => a.localeCompare(b, 'it'));
}

function getMatchingRepartoForShift(shiftLabel) {
    const labelLower = String(shiftLabel || '').toLowerCase();
    const reparti = getCompanyReparti();
    const match = reparti.find(r => labelLower.includes(r.toLowerCase()));
    return match || '';
}

function buildSaasDailyRosterHtml(grid, dayObj) {
    const datiGriglia = (grid && grid.dati_griglia) || {};
    const shifts = getConfiguredShiftsList(datiGriglia, dayObj.dayKey);
    const showTime = isTimeTagsEnabled();

    const workingUnique = new Set();
    const dubbioUnique = new Set();

    const cardsHtml = shifts.map(sh => {
        const cellId = `${dayObj.dayKey}-${sh.slug}`;
        const actualKey = Object.keys(datiGriglia).find(k => k.toLowerCase() === cellId.toLowerCase()) || cellId;
        const rawArr = Array.isArray(datiGriglia[actualKey]) ? datiGriglia[actualKey] : [];
        const people = rawArr
            .filter(p => p && p.name && String(p.name).trim())
            .map(p => ({
                name: String(p.name).trim(),
                inDubbio: Boolean(p.inDubbio),
                timeTag: String(p.timeTag || '').trim()
            }))
            .sort((a, b) => {
                if (a.inDubbio !== b.inDubbio) return a.inDubbio ? 1 : -1;
                return a.name.localeCompare(b.name, 'it');
            });

        const workSet = new Set();
        const dubSet = new Set();
        people.forEach(p => {
            const lk = p.name.toLowerCase();
            if (p.inDubbio) {
                dubSet.add(lk);
                dubbioUnique.add(lk);
            } else {
                workSet.add(lk);
                workingUnique.add(lk);
            }
        });

        const badgeHtml = (!workSet.size && !dubSet.size)
            ? '<span style="font-size:12px; color:#94a3b8; font-weight:700;">0</span>'
            : (!dubSet.size
                ? `<span style="font-size:12px; color:#334155; font-weight:800; background:#f1f5f9; padding:2px 9px; border-radius:999px;">${workSet.size}</span>`
                : `<span style="font-size:12px; color:#92400e; font-weight:800; background:#fef3c7; border:1px solid #fde68a; padding:2px 9px; border-radius:999px;">${workSet.size} + ${dubSet.size} ?</span>`);

        const chipsHtml = people.length > 0
            ? people.map(p => {
                const tagStr = (showTime && p.timeTag) ? ` (${esc(p.timeTag)})` : '';
                return `<button type="button" class="boss-staff-chip editable ${p.inDubbio ? 'dubbio' : ''} boss-person-btn" data-cell-id="${esc(actualKey)}" data-name="${esc(p.name)}" data-in-dubbio="${p.inDubbio ? '1' : '0'}" data-time-tag="${esc(p.timeTag)}" data-shift-label="${esc(sh.label)}" data-day-label="${esc(dayObj.fullLabel)}">${p.inDubbio ? '❓ ' : ''}${esc(p.name)}${tagStr} ▾</button>`;
            }).join('')
            : '<span style="font-size:12.5px; color:#94a3b8; font-style:italic;">Nessuno assegnato</span>';

        const color = getFasciaColor(sh.fascia);
        const icon = getFasciaIcon(sh.fascia, sh.label);
        const fasciaLabel = sh.fascia && sh.fascia !== 'generale' ? ` · ${capitalize(sh.fascia)}` : '';

        return `
            <div style="background:white; border:1px solid #e2e8f0; border-left:4px solid ${color}; border-radius:16px; padding:14px 16px; margin-bottom:10px; box-shadow:0 2px 8px rgba(0,0,0,0.025);">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:10px;">
                    <div style="min-width:0;">
                        <div style="font-size:14.5px; font-weight:800; color:#0f172a;">${icon} ${esc(sh.label)}</div>
                        ${fasciaLabel ? `<div style="font-size:11px; color:#64748b; font-weight:600; text-transform:uppercase;">${esc(sh.fascia)}</div>` : ''}
                    </div>
                    <div style="display:flex; align-items:center; gap:7px; flex-shrink:0;">
                        <button type="button" class="boss-add-shift-btn" data-shift-slug="${esc(sh.slug)}" data-shift-label="${esc(sh.label)}">+ Aggiungi</button>
                        ${badgeHtml}
                    </div>
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:6px;">${chipsHtml}</div>
            </div>
        `;
    }).join('');

    return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px; padding:2px 2px 0;">
            <div style="display:flex; align-items:center; gap:7px;">
                <strong style="font-size:15px; color:#0f172a;">${esc(dayObj.fullLabel)}</strong>
                ${dayObj.isToday ? '<span style="background:#dcfce7; color:#15803d; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">OGGI</span>' : ''}
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
                <span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;">👥 ${workingUnique.size} al lavoro</span>
                ${dubbioUnique.size > 0 ? `<span style="background:#fef3c7; color:#92400e; border:1px dashed #f59e0b; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;">❓ ${dubbioUnique.size} in dubbio</span>` : ''}
            </div>
        </div>
        ${cardsHtml}
        <div style="font-size:11.5px; color:#64748b; font-weight:600; margin:2px 2px 6px;">Tocca un nome per dubbio${showTime ? ', orario' : ''} o rimozione · <strong>+ Aggiungi</strong> per inserire staff</div>
    `;
}

function closeBossDubbioModal() {
    const modal = document.getElementById('boss-dubbio-modal');
    if (modal) modal.style.display = 'none';
    pendingDubbioCtx = null;
}

function openPersonActionModal(ctx) {
    const modal = document.getElementById('boss-dubbio-modal');
    const info = document.getElementById('dubbio-modal-info');
    const titleEl = document.getElementById('dubbio-modal-title');
    const confirmBtn = document.getElementById('dubbio-confirm-btn');
    const timeWrap = document.getElementById('dubbio-time-wrap');
    const timeInput = document.getElementById('dubbio-time-input');
    if (!modal || !info) return;

    pendingDubbioCtx = ctx;
    const isDubbio = Boolean(ctx.inDubbio);
    if (titleEl) titleEl.textContent = isDubbio ? 'Gestisci turno in dubbio' : 'Gestisci turno';
    if (confirmBtn) {
        if (isDubbio) {
            confirmBtn.textContent = '✅ Conferma turno';
            confirmBtn.style.background = '#10b981';
        } else {
            confirmBtn.textContent = '❓ Metti in dubbio';
            confirmBtn.style.background = '#f59e0b';
        }
    }
    if (timeWrap && timeInput) {
        if (isTimeTagsEnabled()) {
            timeWrap.style.display = 'block';
            timeInput.value = ctx.timeTag || '';
        } else {
            timeWrap.style.display = 'none';
            timeInput.value = '';
        }
    }
    info.innerHTML = `<strong>${esc(ctx.name)}</strong><br>${esc(ctx.shiftLabel)} · ${esc(ctx.dayLabel)}`;
    modal.style.display = 'flex';
}

function bindDubbioModalButtonsOnce() {
    const dModal = document.getElementById('boss-dubbio-modal');
    if (!dModal || dModal.dataset.bound) return;
    dModal.dataset.bound = '1';
    document.getElementById('dubbio-confirm-btn')?.addEventListener('click', () => {
        if (!pendingDubbioCtx) return;
        resolveBossDubbio(pendingDubbioCtx.inDubbio ? 'confirm' : 'set_dubbio');
    });
    document.getElementById('dubbio-save-time-btn')?.addEventListener('click', () => resolveBossDubbio('save_time'));
    document.getElementById('dubbio-remove-btn')?.addEventListener('click', () => resolveBossDubbio('remove'));
    document.getElementById('dubbio-cancel-btn')?.addEventListener('click', closeBossDubbioModal);
    dModal.addEventListener('click', (e) => {
        if (e.target === dModal) closeBossDubbioModal();
    });
}

async function resolveBossDubbio(action) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !pendingDubbioCtx) return;
    const { aziendaId, grid, cellId, name, shiftLabel, dayLabel } = pendingDubbioCtx;
    const confirmBtn = document.getElementById('dubbio-confirm-btn');
    const removeBtn = document.getElementById('dubbio-remove-btn');
    const saveTimeBtn = document.getElementById('dubbio-save-time-btn');
    if (confirmBtn) confirmBtn.disabled = true;
    if (removeBtn) removeBtn.disabled = true;
    if (saveTimeBtn) saveTimeBtn.disabled = true;

    try {
        const updatedGrid = JSON.parse(JSON.stringify(grid.dati_griglia || {}));
        const targetKey = Object.keys(updatedGrid).find(k => k.toLowerCase() === cellId.toLowerCase()) || cellId;
        const arr = Array.isArray(updatedGrid[targetKey]) ? updatedGrid[targetKey] : [];
        const nameLower = name.trim().toLowerCase();

        if (action === 'confirm') {
            updatedGrid[targetKey] = arr.map(p => (
                p && String(p.name || '').trim().toLowerCase() === nameLower
                    ? Object.assign({}, p, { inDubbio: false })
                    : p
            ));
        } else if (action === 'set_dubbio') {
            updatedGrid[targetKey] = arr.map(p => (
                p && String(p.name || '').trim().toLowerCase() === nameLower
                    ? Object.assign({}, p, { inDubbio: true })
                    : p
            ));
        } else if (action === 'save_time') {
            const newTag = (document.getElementById('dubbio-time-input')?.value || '').trim();
            updatedGrid[targetKey] = arr.map(p => (
                p && String(p.name || '').trim().toLowerCase() === nameLower
                    ? Object.assign({}, p, { timeTag: newTag })
                    : p
            ));
        } else {
            const filtered = arr.filter(p => !(p && String(p.name || '').trim().toLowerCase() === nameLower));
            if (filtered.length > 0) updatedGrid[targetKey] = filtered;
            else delete updatedGrid[targetKey];
        }

        const nowIso = new Date().toISOString();
        const { error: updErr } = await supabaseClient
            .from('griglie_turni')
            .update({ dati_griglia: updatedGrid, updated_at: nowIso })
            .eq('azienda_id', aziendaId)
            .eq('data_lunedi', grid.data_lunedi);
        if (updErr) throw updErr;

        grid.dati_griglia = updatedGrid;

        // Se pubblicata e si conferma o rimuove un dubbio: reset conferma + notifica solo per questo dipendente
        if (grid.pubblicato && (action === 'confirm' || action === 'remove')) {
            const { data: existingConfs } = await supabaseClient
                .from('conferme_turni')
                .select('id, nome_dipendente')
                .eq('azienda_id', aziendaId)
                .eq('data_lunedi', grid.data_lunedi);
            const idsToDelete = (existingConfs || [])
                .filter(c => c && c.nome_dipendente && String(c.nome_dipendente).trim().toLowerCase() === nameLower)
                .map(c => c.id);
            if (idsToDelete.length > 0) {
                await supabaseClient.from('conferme_turni').delete().in('id', idsToDelete);
            }

            if (window.TurniNotifications && window.TurniNotifications.notifyEmployees) {
                const title = action === 'confirm' ? '✅ Turno Confermato!' : '❌ Turno Annullato';
                const msg = action === 'confirm'
                    ? `Il tuo turno di ${shiftLabel} (${dayLabel}) è stato confermato!`
                    : `Il tuo turno in dubbio di ${shiftLabel} (${dayLabel}) è stato rimosso.`;
                await window.TurniNotifications.notifyEmployees({
                    aziendaId,
                    destinatario: name,
                    titolo: title,
                    messaggio: msg,
                    tipo: 'turni'
                });
            }
        }

        closeBossDubbioModal();
        if (action === 'confirm') {
            notify('✅ Turno confermato', `${name} · ${shiftLabel} (${dayLabel}).`);
        } else if (action === 'set_dubbio') {
            notify('❓ Messo in dubbio', `${name} · ${shiftLabel} (${dayLabel}).`);
        } else if (action === 'save_time') {
            notify('⏰ Orario aggiornato', `${name} · ${shiftLabel} (${dayLabel}).`);
        } else {
            notify('❌ Rimosso dal turno', `${name} · ${shiftLabel} (${dayLabel}).`);
        }
        renderBossAppViews(aziendaId);
    } catch (err) {
        console.error('Errore gestione in dubbio:', err);
        notify('Errore', err.message || 'Impossibile aggiornare il turno.');
    } finally {
        if (confirmBtn) confirmBtn.disabled = false;
        if (removeBtn) removeBtn.disabled = false;
        if (saveTimeBtn) saveTimeBtn.disabled = false;
    }
}

function closeBossPickerModal() {
    const modal = document.getElementById('boss-picker-modal');
    if (modal) modal.style.display = 'none';
    pickerCtx = null;
}

function renderBossPickerFilters() {
    const rowEl = document.getElementById('picker-filter-row');
    if (!rowEl || !pickerCtx) return;
    const reparti = getCompanyReparti();
    const items = [{ value: 'all', label: 'Tutti' }].concat(reparti.map(r => ({ value: r, label: r })));
    rowEl.innerHTML = items.map(it => {
        const isActive = pickerCtx.filterDept.toLowerCase() === it.value.toLowerCase();
        return `<button type="button" class="picker-filter-pill ${isActive ? 'active' : ''}" data-dept="${esc(it.value)}">${esc(it.label)}</button>`;
    }).join('');
    rowEl.querySelectorAll('.picker-filter-pill').forEach(btn => {
        btn.addEventListener('click', () => {
            if (!pickerCtx) return;
            pickerCtx.filterDept = btn.dataset.dept;
            renderBossPickerFilters();
            renderBossPickerList();
        });
    });
}

function renderBossPickerList() {
    const listEl = document.getElementById('picker-staff-list');
    if (!listEl || !pickerCtx) return;

    const { grid, dayObj, shiftSlug, cellId, filterDept, search } = pickerCtx;
    const gridData = grid.dati_griglia || {};
    const targetKey = Object.keys(gridData).find(k => k.toLowerCase() === cellId.toLowerCase()) || cellId;
    const currentArr = Array.isArray(gridData[targetKey]) ? gridData[targetKey] : [];
    const assignedMap = new Map();
    currentArr.forEach(p => {
        if (p && p.name) assignedMap.set(String(p.name).trim().toLowerCase(), Boolean(p.inDubbio));
    });

    const { shiftCounts, daysMap } = computeWeeklyStaffCounts(gridData, bossStaffCache);
    const q = String(search || '').trim().toLowerCase();

    const filtered = (bossStaffCache || []).filter(s => {
        if (!s || !s.name) return false;
        if (filterDept && filterDept !== 'all') {
            const grp = String(s.reparto || s.group || '').trim().toLowerCase();
            if (grp !== filterDept.toLowerCase()) return false;
        }
        if (q && !String(s.name).toLowerCase().includes(q)) return false;
        return true;
    }).sort((a, b) => {
        const fDiff = (b.is_fisso ? 1 : 0) - (a.is_fisso ? 1 : 0);
        if (fDiff !== 0) return fDiff;
        return String(a.name).localeCompare(String(b.name), 'it');
    });

    if (filtered.length === 0) {
        listEl.innerHTML = '<div style="text-align:center; color:#64748b; padding:24px 12px; font-size:13.5px;">Nessun dipendente trovato.<br>Prova a toccare <strong>Tutti</strong>.</div>';
        return;
    }

    listEl.innerHTML = '';
    filtered.forEach(person => {
        const nameKey = String(person.name).trim().toLowerCase();
        const isAssigned = assignedMap.has(nameKey);
        const isDubbio = isAssigned && assignedMap.get(nameKey) === true;
        const count = shiftCounts.get(nameKey) || 0;
        const maxShifts = Number(person.maxshifts ?? person.maxShifts ?? 0);
        const atLimit = maxShifts > 0 && count >= maxShifts;
        const absent = isStaffAbsentOnShift(person.name, dayObj.iso, shiftSlug);
        const conflict = !isAssigned ? findSameFasciaConflict(gridData, dayObj.dayKey, shiftSlug, person.name) : null;
        const workedDays = daysMap.get(nameKey);
        const wouldBe7thDay = !person.is_fisso && workedDays && workedDays.size >= 6 && !workedDays.has(dayObj.dayKey);
        const grpLabel = String(person.reparto || person.group || '').trim();

        const row = document.createElement('button');
        row.type = 'button';
        row.className = `picker-staff-row${isAssigned ? (isDubbio ? ' is-dubbio' : ' is-assigned') : ''}`;

        const badges = [];
        badges.push(`<span class="picker-badge ${atLimit ? 'limit' : 'count'}">${count}${maxShifts > 0 ? '/' + maxShifts : ''} turni</span>`);
        if (grpLabel && filterDept === 'all') badges.push(`<span class="picker-badge count">${esc(grpLabel)}</span>`);
        if (person.is_fisso) badges.push('<span class="picker-badge count">🔒 Fisso</span>');
        if (absent) badges.push(`<span class="picker-badge absent">🏖️ ${esc(absent.stato === 'APPROVATA' ? 'Assente' : 'Richiesta')}</span>`);
        if (conflict) badges.push(`<span class="picker-badge conflict">⛔ Già in ${esc(conflict)}</span>`);
        if (!isAssigned && wouldBe7thDay) badges.push('<span class="picker-badge days6">⚠️ 6/6 gg</span>');

        const pillHtml = isAssigned
            ? (isDubbio ? '<span class="picker-check dubbio">❓ In dubbio</span>' : '<span class="picker-check in">✓ In turno</span>')
            : '<span class="picker-check add">+ Aggiungi</span>';

        row.innerHTML = `
            <div style="min-width:0; flex:1;">
                <div style="font-size:14.5px; font-weight:800; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${esc(person.name)}</div>
                <div class="picker-badges">${badges.join('')}</div>
            </div>
            ${pillHtml}
        `;
        row.addEventListener('click', () => toggleStaffInShift(person));
        listEl.appendChild(row);
    });
}

async function toggleStaffInShift(person) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !pickerCtx || !person || !person.name) return;

    const { grid, dayObj, shiftSlug, cellId } = pickerCtx;
    const updatedGrid = JSON.parse(JSON.stringify(grid.dati_griglia || {}));
    const targetKey = Object.keys(updatedGrid).find(k => k.toLowerCase() === cellId.toLowerCase()) || cellId;
    const currentArr = Array.isArray(updatedGrid[targetKey]) ? updatedGrid[targetKey] : [];
    const nameLower = String(person.name).trim().toLowerCase();
    const exists = currentArr.some(p => p && String(p.name || '').trim().toLowerCase() === nameLower);

    if (exists) {
        const filtered = currentArr.filter(p => !(p && String(p.name || '').trim().toLowerCase() === nameLower));
        if (filtered.length > 0) updatedGrid[targetKey] = filtered;
        else delete updatedGrid[targetKey];
    } else {
        const conflict = findSameFasciaConflict(updatedGrid, dayObj.dayKey, shiftSlug, person.name);
        if (conflict) {
            alert(`Impossibile inserire: "${person.name}" è già assegnato a "${conflict}" nella stessa fascia di questo giorno.`);
            return;
        }

        const absent = isStaffAbsentOnShift(person.name, dayObj.iso, shiftSlug);
        if (absent) {
            if (!confirm(`⚠️ ATTENZIONE ASSENZA:\n\n"${person.name}" ha un'assenza registrata per questa data/turno.\n\nForzare l'inserimento?`)) return;
        }

        if (!person.is_fisso) {
            const { daysMap } = computeWeeklyStaffCounts(updatedGrid, bossStaffCache);
            const workedDays = daysMap.get(nameLower);
            if (workedDays && workedDays.size >= 6 && !workedDays.has(dayObj.dayKey)) {
                if (!confirm(`⚠️ ATTENZIONE LEGALE:\n\n${person.name} è a CHIAMATA e verrebbe inserito per il 7° giorno in questa settimana.\n\nForzare comunque?`)) return;
            }
        }

        const asDubbio = Boolean(document.getElementById('picker-insert-dubbio')?.checked);
        const timeTag = isTimeTagsEnabled() ? (document.getElementById('picker-time-input')?.value || '').trim() : '';
        const newEntry = { name: person.name, inDubbio: asDubbio };
        if (timeTag) newEntry.timeTag = timeTag;
        currentArr.push(newEntry);
        updatedGrid[targetKey] = currentArr;

        // Automazione Camere (fa_camere) se l'azienda ha un turno camere
        if (person.fa_camere && (shiftSlug === 'cucina_pranzo' || shiftSlug === 'sala_pranzo')) {
            const camShiftExists = (activeCompanyConfig?.turni || []).some(t => slugShift(t) === 'camere');
            if (camShiftExists) {
                const camKeyRaw = `${dayObj.dayKey}-camere`;
                const camKey = Object.keys(updatedGrid).find(k => k.toLowerCase() === camKeyRaw.toLowerCase()) || camKeyRaw;
                const camArr = Array.isArray(updatedGrid[camKey]) ? updatedGrid[camKey] : [];
                if (!camArr.some(p => p && String(p.name || '').trim().toLowerCase() === nameLower)) {
                    camArr.push({ name: person.name, inDubbio: false });
                    updatedGrid[camKey] = camArr;
                    notify('🛏️ Camere aggiunte', `${person.name} aggiunto in automatico anche alle Camere.`);
                }
            }
        }
    }

    try {
        const nowIso = new Date().toISOString();
        const { error } = await supabaseClient
            .from('griglie_turni')
            .update({ dati_griglia: updatedGrid, updated_at: nowIso })
            .eq('azienda_id', activeAziendaId)
            .eq('data_lunedi', grid.data_lunedi);
        if (error) throw error;

        grid.dati_griglia = updatedGrid;
        renderBossPickerList();
        const rosterEl = document.getElementById('boss-day-roster');
        if (rosterEl && activeSelectedDay) {
            rosterEl.innerHTML = buildSaasDailyRosterHtml(grid, activeSelectedDay);
            bindRosterInteractions(grid, activeSelectedDay);
        }
    } catch (err) {
        console.error('Errore salvataggio turno:', err);
        notify('Errore', err.message || 'Impossibile salvare la modifica.');
    }
}

function openBossPickerModal(grid, dayObj, shiftSlug, shiftLabel) {
    const modal = document.getElementById('boss-picker-modal');
    if (!modal || !grid || !dayObj) return;
    const matchedDept = getMatchingRepartoForShift(shiftLabel);
    pickerCtx = {
        grid,
        dayObj,
        shiftSlug,
        shiftLabel,
        cellId: `${dayObj.dayKey}-${shiftSlug}`,
        filterDept: matchedDept || 'all',
        search: ''
    };

    const titleEl = document.getElementById('picker-shift-title');
    const subEl = document.getElementById('picker-day-subtitle');
    const searchEl = document.getElementById('picker-search-input');
    const dubbioCb = document.getElementById('picker-insert-dubbio');
    const timeWrap = document.getElementById('picker-time-wrap');
    const timeInput = document.getElementById('picker-time-input');

    if (titleEl) titleEl.textContent = shiftLabel;
    if (subEl) subEl.textContent = dayObj.fullLabel;
    if (searchEl) searchEl.value = '';
    if (dubbioCb) dubbioCb.checked = false;
    if (timeWrap && timeInput) {
        timeWrap.style.display = isTimeTagsEnabled() ? 'block' : 'none';
        timeInput.value = '';
    }

    if (!modal.dataset.bound) {
        modal.dataset.bound = '1';
        document.getElementById('picker-close-btn')?.addEventListener('click', closeBossPickerModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeBossPickerModal();
        });
        searchEl?.addEventListener('input', (e) => {
            if (!pickerCtx) return;
            pickerCtx.search = e.target.value;
            renderBossPickerList();
        });
    }

    renderBossPickerFilters();
    renderBossPickerList();
    modal.style.display = 'flex';
}

function closeNewWeekModal() {
    const modal = document.getElementById('boss-new-week-modal');
    if (modal) modal.style.display = 'none';
}

function openNewWeekModal(sourceGrid) {
    const modal = document.getElementById('boss-new-week-modal');
    if (!modal) return;
    const dateInput = document.getElementById('new-week-monday');
    const titleInput = document.getElementById('new-week-title');

    const suggested = getNextMondayIso(sourceGrid?.data_lunedi || null);
    if (dateInput) dateInput.value = suggested;
    if (titleInput) titleInput.value = formatWeekTitleFromMonday(suggested);

    const runCreate = async (mode) => {
        const supabaseClient = getSupabaseClient();
        if (!supabaseClient || !activeAziendaId) return;
        const mondayVal = (dateInput?.value || '').trim();
        const titleVal = (titleInput?.value || '').trim() || formatWeekTitleFromMonday(mondayVal);
        if (!mondayVal) {
            notify('Data mancante', 'Seleziona il lunedì della settimana.');
            return;
        }
        const cloneBtn = document.getElementById('btn-new-week-clone');
        const emptyBtn = document.getElementById('btn-new-week-empty');
        if (cloneBtn) cloneBtn.disabled = true;
        if (emptyBtn) emptyBtn.disabled = true;

        try {
            const newGrid = {
                _metadata_title: titleVal,
                _metadata_start_date: mondayVal,
                _metadata_assenze: {}
            };
            if (mode === 'clone' && sourceGrid && sourceGrid.dati_griglia) {
                for (const [k, v] of Object.entries(sourceGrid.dati_griglia)) {
                    if (k.startsWith('_metadata') || !Array.isArray(v)) continue;
                    newGrid[k] = JSON.parse(JSON.stringify(v));
                }
            }
            const nowIso = new Date().toISOString();
            const { data: existing } = await supabaseClient
                .from('griglie_turni')
                .select('id')
                .eq('azienda_id', activeAziendaId)
                .eq('data_lunedi', mondayVal)
                .maybeSingle();

            if (existing && existing.id) {
                if (!confirm(`Esiste già una settimana per il ${mondayVal}. Vuoi sovrascriverla?`)) return;
                const { error } = await supabaseClient
                    .from('griglie_turni')
                    .update({ dati_griglia: newGrid, updated_at: nowIso, stato: 'bozza', pubblicato: false })
                    .eq('id', existing.id);
                if (error) throw error;
            } else {
                const { error } = await supabaseClient
                    .from('griglie_turni')
                    .insert({
                        azienda_id: activeAziendaId,
                        data_lunedi: mondayVal,
                        dati_griglia: newGrid,
                        updated_at: nowIso,
                        stato: 'bozza',
                        pubblicato: false
                    });
                if (error) throw error;
            }

            closeNewWeekModal();
            notify(
                mode === 'clone' ? '📄 Settimana copiata!' : '✨ Nuova bozza pronta!',
                `${titleVal} · Tocca Pubblica quando hai finito.`
            );
            activeWeekDate = mondayVal;
            activeBossDayIso = mondayVal;
            renderBossAppViews(activeAziendaId, { overrideWeekDate: mondayVal });
        } catch (err) {
            console.error('Errore creazione settimana:', err);
            notify('Errore', err.message || 'Impossibile creare la settimana.');
        } finally {
            if (cloneBtn) cloneBtn.disabled = false;
            if (emptyBtn) emptyBtn.disabled = false;
        }
    };

    if (!modal.dataset.bound) {
        modal.dataset.bound = '1';
        dateInput?.addEventListener('change', () => {
            if (titleInput && dateInput.value) {
                titleInput.value = formatWeekTitleFromMonday(dateInput.value);
            }
        });
        document.getElementById('btn-new-week-cancel')?.addEventListener('click', closeNewWeekModal);
        modal.addEventListener('click', (e) => {
            if (e.target === modal) closeNewWeekModal();
        });
    }

    const cloneBtn = document.getElementById('btn-new-week-clone');
    const emptyBtn = document.getElementById('btn-new-week-empty');
    if (cloneBtn) cloneBtn.onclick = () => runCreate('clone');
    if (emptyBtn) emptyBtn.onclick = () => runCreate('empty');
    modal.style.display = 'flex';
}

async function publishBossWeek(grid) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !grid || !activeAziendaId) return;
    const isRepublish = Boolean(grid.pubblicato);
    const weekDate = grid.data_lunedi;
    const settimanaStr = new Date(weekDate).toLocaleDateString('it-IT');

    if (!confirm(isRepublish
        ? `Vuoi inviare le modifiche della settimana del ${settimanaStr} ai dipendenti?`
        : `Vuoi PUBBLICARE la settimana del ${settimanaStr} sull'App dei dipendenti?`)) {
        return;
    }

    const pubBtn = document.getElementById('boss-btn-publish');
    if (pubBtn) {
        pubBtn.disabled = true;
        pubBtn.textContent = 'Pubblicazione...';
    }

    try {
        const nowIso = new Date().toISOString();
        const { error } = await supabaseClient
            .from('griglie_turni')
            .update({ pubblicato: true, updated_at: nowIso, stato: 'pubblicato' })
            .eq('azienda_id', activeAziendaId)
            .eq('data_lunedi', weekDate);
        if (error) throw error;

        if (!isRepublish) {
            await supabaseClient
                .from('conferme_turni')
                .delete()
                .eq('azienda_id', activeAziendaId)
                .eq('data_lunedi', weekDate);

            if (window.TurniNotifications && window.TurniNotifications.notifyEmployees) {
                await window.TurniNotifications.notifyEmployees({
                    aziendaId: activeAziendaId,
                    destinatario: 'TUTTI',
                    titolo: '📅 Nuovi Turni Pubblicati!',
                    messaggio: `Sono online i turni della settimana del ${settimanaStr}. Apri l'app per consultarli.`,
                    tipo: 'turni'
                });
            }
            lastPublishedSnapshotByWeek[weekDate] = JSON.parse(JSON.stringify(grid.dati_griglia || {}));
            notify('🚀 Turni pubblicati!', 'Notifica inviata a tutto lo staff.');
        } else {
            const prevSnap = lastPublishedSnapshotByWeek[weekDate];
            const changedNames = prevSnap ? computeChangedEmployees(prevSnap, grid.dati_griglia || {}) : [];
            lastPublishedSnapshotByWeek[weekDate] = JSON.parse(JSON.stringify(grid.dati_griglia || {}));

            if (changedNames.length > 0) {
                const changedSet = new Set(changedNames.map(n => n.toLowerCase()));
                const { data: existingConfs } = await supabaseClient
                    .from('conferme_turni')
                    .select('id, nome_dipendente')
                    .eq('azienda_id', activeAziendaId)
                    .eq('data_lunedi', weekDate);
                const idsToDelete = (existingConfs || [])
                    .filter(c => c && c.nome_dipendente && changedSet.has(String(c.nome_dipendente).trim().toLowerCase()))
                    .map(c => c.id);
                if (idsToDelete.length > 0) {
                    await supabaseClient.from('conferme_turni').delete().in('id', idsToDelete);
                }
                if (window.TurniNotifications && window.TurniNotifications.notifyEmployees) {
                    await Promise.allSettled(
                        changedNames.map(nome =>
                            window.TurniNotifications.notifyEmployees({
                                aziendaId: activeAziendaId,
                                destinatario: nome,
                                titolo: '🔄 Turni Aggiornati!',
                                messaggio: `Un tuo turno della settimana del ${settimanaStr} è stato aggiornato. Apri l'app per vederlo.`,
                                tipo: 'turni'
                            })
                        )
                    );
                }
                notify('🚀 Aggiornati!', `Avvisati: ${changedNames.join(', ')}`);
            } else {
                notify('✓ Online', 'Settimana aggiornata sull\'app.');
            }
        }

        renderBossAppViews(activeAziendaId);
    } catch (err) {
        console.error('Errore pubblicazione settimana:', err);
        notify('Errore', err.message || 'Impossibile pubblicare la settimana.');
        if (pubBtn) pubBtn.disabled = false;
    }
}

function bindRosterInteractions(selectedGrid, selectedDay) {
    activeSelectedGrid = selectedGrid;
    activeSelectedDay = selectedDay;

    document.querySelectorAll('#boss-day-roster .boss-person-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openPersonActionModal({
                aziendaId: activeAziendaId,
                grid: selectedGrid,
                cellId: btn.dataset.cellId,
                name: btn.dataset.name,
                inDubbio: btn.dataset.inDubbio === '1',
                timeTag: btn.dataset.timeTag || '',
                dayLabel: btn.dataset.dayLabel,
                shiftLabel: btn.dataset.shiftLabel
            });
        });
    });

    document.querySelectorAll('#boss-day-roster .boss-add-shift-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            openBossPickerModal(selectedGrid, selectedDay, btn.dataset.shiftSlug, btn.dataset.shiftLabel);
        });
    });

    bindDubbioModalButtonsOnce();
}

export async function renderBossAppViews(aziendaId, options = {}) {
    const supabaseClient = getSupabaseClient();
    const giornoEl = document.getElementById('boss-giorno-content');
    const confermeEl = document.getElementById('boss-conferme-content');
    const presentiEl = document.getElementById('boss-presenti-content');
    const assenzeEl = document.getElementById('boss-assenze-content');

    if (!supabaseClient || !aziendaId) return;
    if (options.resetSelection || aziendaId !== activeAziendaId) {
        activeWeekDate = null;
        activeBossDayIso = null;
        lastPublishedSnapshotByWeek = {};
    }
    activeAziendaId = aziendaId;
    if (options.onToast) toastCallback = options.onToast;
    if (options.overrideWeekDate) activeWeekDate = options.overrideWeekDate;

    try {
        const [
            { data: griglie },
            { data: configRow },
            { data: staffRows },
            { data: allAbs },
            { data: activeShifts },
            { data: recentShifts }
        ] = await Promise.all([
            supabaseClient
                .from('griglie_turni')
                .select('id, data_lunedi, pubblicato, dati_griglia, updated_at')
                .eq('azienda_id', activeAziendaId)
                .neq('data_lunedi', '1970-01-01')
                .order('data_lunedi', { ascending: false })
                .limit(12),
            supabaseClient
                .from('griglie_turni')
                .select('dati_griglia')
                .eq('azienda_id', activeAziendaId)
                .eq('data_lunedi', '1970-01-01')
                .maybeSingle(),
            supabaseClient
                .from('staff')
                .select('*')
                .eq('azienda_id', activeAziendaId)
                .order('name'),
            supabaseClient
                .from('assenze_globali')
                .select('*')
                .eq('azienda_id', activeAziendaId)
                .neq('stato', 'RIFIUTATA')
                .order('data_inizio', { ascending: true }),
            supabaseClient
                .from('timbrature')
                .select('id, nome_dipendente, ingresso')
                .eq('azienda_id', activeAziendaId)
                .is('uscita', null)
                .order('ingresso', { ascending: false }),
            supabaseClient
                .from('timbrature')
                .select('id, nome_dipendente, ingresso, uscita, chiusa_automaticamente')
                .eq('azienda_id', activeAziendaId)
                .order('ingresso', { ascending: false })
                .limit(15)
        ]);

        activeCompanyConfig = configRow && configRow.dati_griglia
            ? (typeof configRow.dati_griglia === 'string' ? JSON.parse(configRow.dati_griglia) : configRow.dati_griglia)
            : null;
        bossStaffCache = staffRows || [];
        bossAbsencesCache = allAbs || [];
        const pendingAbs = (allAbs || []).filter(a => a.stato === 'IN ATTESA');

        (griglie || []).forEach(g => {
            if (g && g.pubblicato && g.data_lunedi && !lastPublishedSnapshotByWeek[g.data_lunedi]) {
                lastPublishedSnapshotByWeek[g.data_lunedi] = JSON.parse(JSON.stringify(g.dati_griglia || {}));
            }
        });

        const publishedWeeks = (griglie || []).filter(g => g.pubblicato);
        let selectedGrid = null;
        if (activeWeekDate) {
            selectedGrid = (griglie || []).find(g => g.data_lunedi === activeWeekDate) || null;
        }
        if (!selectedGrid) {
            selectedGrid = publishedWeeks[0] || (griglie || [])[0] || null;
        }
        if (selectedGrid) {
            activeWeekDate = selectedGrid.data_lunedi;
        }

        const weekOptionsHtml = (griglie || []).map(g => {
            const rawTitle = g.dati_griglia && g.dati_griglia._metadata_title && String(g.dati_griglia._metadata_title).trim();
            const title = rawTitle || `Settimana del ${new Date(g.data_lunedi).toLocaleDateString('it-IT')}`;
            const statusBadge = g.pubblicato ? ' 🟢' : ' · 📝 Bozza';
            const sel = selectedGrid && g.data_lunedi === selectedGrid.data_lunedi ? 'selected' : '';
            return `<option value="${esc(g.data_lunedi)}" ${sel}>${esc(title)}${statusBadge}</option>`;
        }).join('');

        // --- 0. VISTA GIORNO & EDITOR TURNI MOBILE ---
        if (giornoEl) {
            if (!selectedGrid) {
                giornoEl.innerHTML = `
                    <div class="empty-state" style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:32px 20px;">
                        <div style="font-size:38px; margin-bottom:10px;">📅</div>
                        <div style="font-weight:700; color:#0f172a; margin-bottom:6px;">Nessuna settimana creata</div>
                        <div style="font-size:13px; color:#64748b; margin-bottom:16px;">Crea la prima settimana direttamente dal telefono.</div>
                        <button type="button" id="boss-btn-new-week-empty" class="login-btn" style="background:#2563eb; max-width:260px; margin:0 auto;">📅 Crea prima settimana</button>
                    </div>
                `;
                document.getElementById('boss-btn-new-week-empty')?.addEventListener('click', () => openNewWeekModal(null));
            } else {
                const weekDays = buildWeekDays(selectedGrid.data_lunedi);
                const selectedDay = options.overrideWeekDate
                    ? (weekDays.find(d => d.isToday) || weekDays[0])
                    : (weekDays.find(d => d.iso === activeBossDayIso) || weekDays.find(d => d.isToday) || weekDays[0]);
                activeBossDayIso = selectedDay.iso;

                const dayPillsHtml = weekDays.map(d => {
                    const cls = ['boss-day-pill', d.isToday ? 'is-today' : '', d.iso === selectedDay.iso ? 'active' : ''].filter(Boolean).join(' ');
                    return `<button type="button" class="${cls}" data-day-iso="${esc(d.iso)}">
                        <span class="boss-day-pill-name">${esc(d.shortName)}</span>
                        <span class="boss-day-pill-num">${esc(d.dayNum || '•')}</span>
                    </button>`;
                }).join('');

                const draftBanner = !selectedGrid.pubblicato
                    ? `<div style="background:#fef3c7; border:1px solid #fde68a; color:#92400e; font-size:12px; font-weight:700; padding:7px 11px; border-radius:10px; margin-bottom:10px;">📝 Settimana in bozza (non ancora visibile ai dipendenti) — tocca <strong>🚀 Pubblica</strong> quando sei pronto.</div>`
                    : '';

                giornoEl.innerHTML = `
                    <select id="boss-giorno-week-select" class="login-input" style="margin-bottom:10px; background:white;">${weekOptionsHtml}</select>
                    <div class="boss-editor-bar">
                        <button type="button" id="boss-btn-new-week" class="boss-editor-btn secondary">📅 Nuova sett.</button>
                        <button type="button" id="boss-btn-publish" class="boss-editor-btn ${selectedGrid.pubblicato ? 'publish-clean' : 'publish-dirty'}">${selectedGrid.pubblicato ? '✓ Pubblicata · Aggiorna' : '🚀 Pubblica'}</button>
                    </div>
                    ${draftBanner}
                    <div id="boss-day-strip" class="boss-day-strip">${dayPillsHtml}</div>
                    <div id="boss-day-roster">${buildSaasDailyRosterHtml(selectedGrid, selectedDay)}</div>
                `;

                bindRosterInteractions(selectedGrid, selectedDay);

                document.getElementById('boss-btn-new-week')?.addEventListener('click', () => openNewWeekModal(selectedGrid));
                document.getElementById('boss-btn-publish')?.addEventListener('click', () => publishBossWeek(selectedGrid));

                document.getElementById('boss-giorno-week-select')?.addEventListener('change', (e) => {
                    renderBossAppViews(activeAziendaId, { overrideWeekDate: e.target.value });
                });

                document.querySelectorAll('#boss-day-strip .boss-day-pill').forEach(pill => {
                    pill.addEventListener('click', () => {
                        const picked = weekDays.find(d => d.iso === pill.dataset.dayIso);
                        if (!picked) return;
                        activeBossDayIso = picked.iso;
                        document.querySelectorAll('#boss-day-strip .boss-day-pill').forEach(b => {
                            b.classList.toggle('active', b.dataset.dayIso === picked.iso);
                        });
                        const rosterEl = document.getElementById('boss-day-roster');
                        if (rosterEl) {
                            rosterEl.innerHTML = buildSaasDailyRosterHtml(selectedGrid, picked);
                            bindRosterInteractions(selectedGrid, picked);
                        }
                    });
                });
            }
        }

        // --- 1. VISTA CONFERME TURNI ---
        if (confermeEl) {
            const assignedSet = new Set();
            if (selectedGrid && selectedGrid.dati_griglia) {
                for (const [key, arr] of Object.entries(selectedGrid.dati_griglia)) {
                    if (key.startsWith('_metadata') || !Array.isArray(arr)) continue;
                    arr.forEach(p => {
                        if (p && p.name && p.name.trim()) assignedSet.add(p.name.trim());
                    });
                }
            }
            const assignedStaff = Array.from(assignedSet).sort((a, b) => a.localeCompare(b, 'it'));

            let confermeRows = [];
            if (activeWeekDate) {
                const { data: cData } = await supabaseClient
                    .from('conferme_turni')
                    .select('nome_dipendente, confermato_il')
                    .eq('azienda_id', activeAziendaId)
                    .eq('data_lunedi', activeWeekDate);
                confermeRows = cData || [];
            }

            const confermeMap = {};
            confermeRows.forEach(r => { confermeMap[r.nome_dipendente] = r.confermato_il; });

            const confirmedList = [];
            const missingList = [];
            assignedStaff.forEach(name => {
                if (confermeMap[name]) confirmedList.push({ name, at: confermeMap[name] });
                else missingList.push(name);
            });
            confermeRows.forEach(r => {
                if (!assignedSet.has(r.nome_dipendente)) {
                    confirmedList.push({ name: r.nome_dipendente, at: r.confermato_il });
                }
            });
            missingNamesCache = missingList;

            const totalAssigned = assignedStaff.length;
            const totalConfirmed = assignedStaff.filter(n => Boolean(confermeMap[n])).length;
            const pct = totalAssigned > 0 ? Math.round((totalConfirmed / totalAssigned) * 100) : 0;

            const confirmedHtml = confirmedList.length > 0
                ? confirmedList.map(c => {
                    const d = new Date(c.at);
                    const when = `${d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
                    return `<div style="display:flex; justify-content:space-between; align-items:center; padding:9px 12px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; font-size:13.5px;">
                        <span style="font-weight:700; color:#166534;">✅ ${esc(c.name)}</span>
                        <span style="color:#15803d; font-size:12px;">${when}</span>
                    </div>`;
                }).join('')
                : '<div style="font-size:13px; color:#64748b; text-align:center; padding:10px;">Nessuna conferma ancora ricevuta.</div>';

            const missingHtml = missingList.length > 0
                ? missingList.map(name => `<span style="display:inline-flex; align-items:center; gap:4px; background:#fef3c7; color:#92400e; border:1px solid #fde68a; border-radius:999px; padding:5px 11px; font-size:12.5px; font-weight:600;">⏳ ${esc(name)}</span>`).join('')
                : (totalAssigned > 0 ? '<div style="font-size:13.5px; color:#166534; font-weight:700;">🎉 Tutti hanno confermato i turni!</div>' : '<div style="font-size:13px; color:#64748b;">Nessun dipendente assegnato in questa settimana.</div>');

            const dubbioEntries = [];
            if (selectedGrid && selectedGrid.dati_griglia) {
                for (const [key, arr] of Object.entries(selectedGrid.dati_griglia)) {
                    if (key.startsWith('_metadata') || !Array.isArray(arr)) continue;
                    const parts = key.split('-');
                    const dayRaw = parts[0] || '';
                    const dayLabel = dayRaw ? dayRaw.charAt(0).toUpperCase() + dayRaw.slice(1) : '';
                    const shiftRaw = parts.slice(1).join(' ').replace(/_/g, ' ');
                    const shiftLabel = shiftRaw ? shiftRaw.charAt(0).toUpperCase() + shiftRaw.slice(1) : key;
                    arr.forEach(p => {
                        if (p && p.name && p.name.trim() && p.inDubbio) {
                            dubbioEntries.push({
                                cellId: key,
                                name: p.name.trim(),
                                timeTag: String(p.timeTag || '').trim(),
                                dayLabel,
                                shiftLabel
                            });
                        }
                    });
                }
            }

            const dubbioCardHtml = dubbioEntries.length > 0
                ? `<div style="background:white; border:1px solid #fde68a; border-radius:18px; padding:16px; margin-top:16px;">
                    <div style="font-size:12px; font-weight:700; color:#b45309; text-transform:uppercase; margin-bottom:10px;">❓ Turni in dubbio (${dubbioEntries.length})</div>
                    <div style="display:flex; flex-wrap:wrap; gap:7px;">
                        ${dubbioEntries.map(d => `<button type="button" class="boss-app-dubbio-btn" data-cell-id="${esc(d.cellId)}" data-name="${esc(d.name)}" data-time-tag="${esc(d.timeTag)}" data-day-label="${esc(d.dayLabel)}" data-shift-label="${esc(d.shiftLabel)}" style="display:inline-flex; align-items:center; gap:5px; background:#fef3c7; color:#92400e; border:1.5px dashed #f59e0b; border-radius:999px; padding:6px 12px; font-size:12.5px; font-weight:700; cursor:pointer;">❓ ${esc(d.name)} · ${esc(d.dayLabel.slice(0, 3))} ${esc(d.shiftLabel)} ▾</button>`).join('')}
                    </div>
                    <div style="font-size:11.5px; color:#92400e; margin-top:8px;">Tocca un turno per confermarlo o toglierlo con 1 tap.</div>
                </div>`
                : '';

            confermeEl.innerHTML = `
                ${weekOptionsHtml ? `<select id="boss-app-week-select" class="login-input" style="margin-bottom:14px; background:white;">${weekOptionsHtml}</select>` : ''}

                <div style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:18px; margin-bottom:16px; box-shadow:0 4px 12px rgba(0,0,0,0.03);">
                    <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;">
                        <span style="font-size:15px; font-weight:700; color:#0f172a;">${totalConfirmed} su ${totalAssigned} confermati</span>
                        <span style="font-size:18px; font-weight:800; color:${pct === 100 && totalAssigned > 0 ? '#10b981' : '#2563eb'};">${pct}%</span>
                    </div>
                    <div style="width:100%; height:12px; background:#e2e8f0; border-radius:999px; overflow:hidden; margin-bottom:16px;">
                        <div style="width:${pct}%; height:100%; background:${pct === 100 && totalAssigned > 0 ? '#10b981' : '#3b82f6'}; border-radius:999px; transition:width 0.3s;"></div>
                    </div>

                    <div style="display:flex; flex-direction:column; gap:8px;">
                        ${missingList.length > 0 ? `<button id="boss-app-remind-btn" type="button" class="login-btn" style="background:#f59e0b; padding:13px; font-size:14.5px; box-shadow:0 4px 12px rgba(245,158,11,0.25);">🔔 Sollecita chi manca (${missingList.length})</button>` : ''}
                        ${confirmedList.length > 0 ? `<button id="boss-app-reset-btn" type="button" style="width:100%; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:12px; padding:11px; font-size:13.5px; font-weight:600; cursor:pointer;">🔄 Resetta conferme settimana</button>` : ''}
                    </div>
                </div>

                <div style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:16px; margin-bottom:16px;">
                    <div style="font-size:12px; font-weight:700; color:#b45309; text-transform:uppercase; margin-bottom:10px;">⏳ Mancano ancora (${missingList.length})</div>
                    <div style="display:flex; flex-wrap:wrap; gap:7px;">${missingHtml}</div>
                </div>

                <div style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:16px;">
                    <div style="font-size:12px; font-weight:700; color:#15803d; text-transform:uppercase; margin-bottom:10px;">✅ Confermati (${confirmedList.length})</div>
                    <div style="display:flex; flex-direction:column; gap:7px;">${confirmedHtml}</div>
                </div>
                ${dubbioCardHtml}
            `;

            document.querySelectorAll('.boss-app-dubbio-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (!selectedGrid) return;
                    openPersonActionModal({
                        aziendaId: activeAziendaId,
                        grid: selectedGrid,
                        cellId: btn.dataset.cellId,
                        name: btn.dataset.name,
                        inDubbio: true,
                        timeTag: btn.dataset.timeTag || '',
                        dayLabel: btn.dataset.dayLabel,
                        shiftLabel: btn.dataset.shiftLabel
                    });
                });
            });

            bindDubbioModalButtonsOnce();

            document.getElementById('boss-app-week-select')?.addEventListener('change', (e) => {
                renderBossAppViews(activeAziendaId, { overrideWeekDate: e.target.value });
            });

            document.getElementById('boss-app-remind-btn')?.addEventListener('click', async (e) => {
                const btn = e.currentTarget;
                if (!missingNamesCache.length || !activeWeekDate) return;
                btn.disabled = true;
                btn.textContent = 'Invio solleciti...';
                const settimanaStr = new Date(activeWeekDate).toLocaleDateString('it-IT');
                let sent = 0;
                if (window.TurniNotifications && window.TurniNotifications.notifyEmployees) {
                    await Promise.allSettled(
                        missingNamesCache.map(async (nome) => {
                            await window.TurniNotifications.notifyEmployees({
                                aziendaId: activeAziendaId,
                                destinatario: nome,
                                titolo: '🔔 Conferma i tuoi turni',
                                messaggio: `Ricordati di aprire l'app e confermare i turni della settimana del ${settimanaStr}.`,
                                tipo: 'sollecito_turni'
                            });
                            sent++;
                        })
                    );
                }
                notify('🔔 Sollecito inviato', `Avviso mandato a ${sent} dipendenti.`);
                btn.disabled = false;
                btn.textContent = `🔔 Sollecita chi manca (${missingNamesCache.length})`;
            });

            document.getElementById('boss-app-reset-btn')?.addEventListener('click', async () => {
                if (!activeWeekDate) return;
                if (!confirm('Vuoi resettare tutte le conferme di questa settimana?')) return;
                const { error } = await supabaseClient
                    .from('conferme_turni')
                    .delete()
                    .eq('azienda_id', activeAziendaId)
                    .eq('data_lunedi', activeWeekDate);
                if (error) {
                    notify('Errore', error.message);
                } else {
                    notify('🔄 Reset completato', 'I dipendenti dovranno riconfermare i turni.');
                    renderBossAppViews(activeAziendaId);
                }
            });
        }

        // --- 2. VISTA PRESENTI LIVE & ULTIME TIMBRATURE ---
        if (presentiEl) {
            const activeHtml = (activeShifts && activeShifts.length > 0)
                ? activeShifts.map(t => {
                    const ing = new Date(t.ingresso);
                    const timeStr = ing.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                    return `<div style="display:flex; justify-content:space-between; align-items:center; padding:11px 0; border-bottom:1px solid #f1f5f9;">
                        <span style="font-weight:700; color:#0f172a; font-size:15px;">👤 ${esc(t.nome_dipendente)}</span>
                        <span style="background:#dcfce7; color:#15803d; padding:4px 10px; border-radius:999px; font-size:12px; font-weight:700;">Entrato ${timeStr}</span>
                    </div>`;
                }).join('')
                : '<div style="font-size:14px; color:#64748b; text-align:center; padding:14px;">Nessuno risulta timbrato in entrata al momento.</div>';

            const recentHtml = (recentShifts && recentShifts.length > 0)
                ? recentShifts.map(t => {
                    const ing = new Date(t.ingresso);
                    const dStr = ing.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
                    const iStr = ing.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                    const uStr = t.uscita ? new Date(t.uscita).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : 'In corso';
                    const autoBadge = t.chiusa_automaticamente ? ' <span style="background:#fef3c7; color:#b45309; padding:1px 5px; border-radius:5px; font-size:10px; font-weight:700;">⚠️ Auto</span>' : '';
                    return `<div style="display:flex; justify-content:space-between; align-items:center; padding:9px 0; border-bottom:1px solid #f1f5f9; font-size:13.5px;">
                        <div>
                            <div style="font-weight:600; color:#1e293b;">${esc(t.nome_dipendente)}${autoBadge}</div>
                            <div style="font-size:11.5px; color:#64748b;">${dStr}</div>
                        </div>
                        <div style="font-weight:700; color:${t.uscita ? '#334155' : '#10b981'};">${iStr} - ${uStr}</div>
                    </div>`;
                }).join('')
                : '<div style="font-size:13px; color:#64748b; text-align:center; padding:10px;">Nessuna timbratura recente.</div>';

            presentiEl.innerHTML = `
                <div style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:16px; margin-bottom:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                        <div style="font-size:13px; font-weight:700; color:#15803d; text-transform:uppercase;">🟢 A lavoro adesso (${(activeShifts || []).length})</div>
                        <button id="boss-app-refresh-presenti" type="button" style="background:#f1f5f9; border:none; border-radius:8px; padding:6px 10px; font-size:12px; font-weight:600; cursor:pointer;">🔄 Aggiorna</button>
                    </div>
                    ${activeHtml}
                </div>

                <div style="background:white; border:1px solid #e2e8f0; border-radius:18px; padding:16px;">
                    <div style="font-size:13px; font-weight:700; color:#475569; text-transform:uppercase; margin-bottom:8px;">🕒 Ultime 15 timbrature</div>
                    ${recentHtml}
                </div>
            `;

            document.getElementById('boss-app-refresh-presenti')?.addEventListener('click', () => {
                renderBossAppViews(activeAziendaId);
            });
        }

        // --- 3. VISTA ASSENZE IN ATTESA ---
        const absBadge = document.getElementById('boss-assenze-badge');
        if (absBadge) {
            const pendingCount = pendingAbs.length;
            absBadge.textContent = pendingCount > 99 ? '99+' : String(pendingCount);
            absBadge.style.display = pendingCount > 0 ? 'flex' : 'none';
        }
        if (assenzeEl) {
            const absHtml = pendingAbs.length > 0
                ? pendingAbs.map(a => {
                    const startStr = new Date(a.data_inizio).toLocaleDateString('it-IT');
                    const endStr = new Date(a.data_fine).toLocaleDateString('it-IT');
                    const periodo = a.data_inizio === a.data_fine ? startStr : `${startStr} - ${endStr}`;
                    return `<div style="background:white; border:1px solid #e2e8f0; border-radius:16px; padding:16px; margin-bottom:12px; box-shadow:0 4px 12px rgba(0,0,0,0.03);">
                        <div style="font-weight:800; font-size:16px; color:#0f172a; margin-bottom:4px;">${esc(a.nome_dipendente)}</div>
                        <div style="font-size:13px; color:#475569; margin-bottom:12px;">📅 ${periodo} • ${esc(a.turno_specifico || 'TUTTI')}${a.motivo ? `<br>💬 <em>"${esc(a.motivo)}"</em>` : ''}</div>
                        <div style="display:flex; gap:10px;">
                            <button type="button" class="boss-app-abs-btn" data-id="${esc(a.id)}" data-name="${esc(a.nome_dipendente)}" data-turno="${esc(a.turno_specifico || 'TUTTI')}" data-date="${esc(periodo)}" data-status="APPROVATA" style="flex:1; background:#10b981; color:white; border:none; border-radius:12px; padding:12px; font-size:14px; font-weight:700; cursor:pointer;">✅ Approva</button>
                            <button type="button" class="boss-app-abs-btn" data-id="${esc(a.id)}" data-name="${esc(a.nome_dipendente)}" data-turno="${esc(a.turno_specifico || 'TUTTI')}" data-date="${esc(periodo)}" data-status="RIFIUTATA" style="flex:1; background:#ef4444; color:white; border:none; border-radius:12px; padding:12px; font-size:14px; font-weight:700; cursor:pointer;">❌ Rifiuta</button>
                        </div>
                    </div>`;
                }).join('')
                : '<div class="empty-state"><div class="empty-icon">✨</div><div>Nessuna richiesta di assenza in attesa.</div></div>';

            assenzeEl.innerHTML = absHtml;

            assenzeEl.querySelectorAll('.boss-app-abs-btn').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const { id, name, turno, date, status } = btn.dataset;
                    btn.disabled = true;
                    const { error } = await supabaseClient
                        .from('assenze_globali')
                        .update({ stato: status })
                        .eq('id', id)
                        .eq('azienda_id', activeAziendaId);

                    if (error) {
                        notify('Errore', error.message);
                        btn.disabled = false;
                        return;
                    }

                    if (window.TurniNotifications && window.TurniNotifications.notifyEmployees) {
                        const isApproved = status === 'APPROVATA';
                        window.TurniNotifications.notifyEmployees({
                            aziendaId: activeAziendaId,
                            destinatario: name,
                            titolo: isApproved ? '✅ Richiesta Approvata' : '❌ Richiesta Rifiutata',
                            messaggio: `La tua richiesta (${turno}) per ${date} è stata ${status.toLowerCase()}.`,
                            tipo: isApproved ? 'assenza_approvata' : 'assenza_rifiutata'
                        });
                    }

                    notify(status === 'APPROVATA' ? '✅ Approvata' : '❌ Rifiutata', `Notifica inviata a ${name}.`);
                    renderBossAppViews(activeAziendaId);
                });
            });
        }
    } catch (err) {
        console.error('Errore Boss App Views:', err);
        if (giornoEl) {
            giornoEl.innerHTML = `<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento: ${esc(err.message || err)}</div>`;
        }
        if (confermeEl) {
            confermeEl.innerHTML = `<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento: ${esc(err.message || err)}</div>`;
        }
    }
}

if (typeof window !== 'undefined') {
    window.TurniBossOverview = {
        renderBossAppViews
    };
}
