// Modulo Riepilogo Rapido Capo integrato nell'App Mobile (app_dipendente.html)
import { getSupabaseClient } from '../config.js';

let activeAziendaId = null;
let activeWeekDate = null;
let missingNamesCache = [];
let toastCallback = null;
let pendingDubbioCtx = null;

function closeBossDubbioModal() {
    const modal = document.getElementById('boss-dubbio-modal');
    if (modal) modal.style.display = 'none';
    pendingDubbioCtx = null;
}

async function resolveBossDubbio(action) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !pendingDubbioCtx) return;
    const { aziendaId, grid, cellId, name, shiftLabel, dayLabel } = pendingDubbioCtx;
    const confirmBtn = document.getElementById('dubbio-confirm-btn');
    const removeBtn = document.getElementById('dubbio-remove-btn');
    if (confirmBtn) confirmBtn.disabled = true;
    if (removeBtn) removeBtn.disabled = true;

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
        } else {
            const filtered = arr.filter(p => !(p && String(p.name || '').trim().toLowerCase() === nameLower));
            if (filtered.length > 0) updatedGrid[targetKey] = filtered;
            else delete updatedGrid[targetKey];
        }

        const { error: updErr } = await supabaseClient
            .from('griglie_turni')
            .update({ dati_griglia: updatedGrid, updated_at: new Date().toISOString() })
            .eq('azienda_id', aziendaId)
            .eq('data_lunedi', grid.data_lunedi);
        if (updErr) throw updErr;

        // Reset conferma SOLO per questo dipendente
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

        closeBossDubbioModal();
        notify(
            action === 'confirm' ? '✅ Turno confermato' : '❌ Rimosso dal turno',
            `${name} avvisato per ${shiftLabel} (${dayLabel}).`
        );
        renderBossAppViews(aziendaId);
    } catch (err) {
        console.error('Errore gestione in dubbio:', err);
        notify('Errore', err.message || 'Impossibile aggiornare il turno.');
    } finally {
        if (confirmBtn) confirmBtn.disabled = false;
        if (removeBtn) removeBtn.disabled = false;
    }
}

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function notify(title, msg) {
    if (typeof toastCallback === 'function') {
        toastCallback(title, msg);
    }
}

export async function renderBossAppViews(aziendaId, options = {}) {
    const supabaseClient = getSupabaseClient();
    const confermeEl = document.getElementById('boss-conferme-content');
    const presentiEl = document.getElementById('boss-presenti-content');
    const assenzeEl = document.getElementById('boss-assenze-content');

    if (!supabaseClient || !aziendaId) return;
    activeAziendaId = aziendaId;
    if (options.onToast) toastCallback = options.onToast;
    if (options.overrideWeekDate) activeWeekDate = options.overrideWeekDate;

    try {
        const [
            { data: griglie },
            { data: activeShifts },
            { data: recentShifts },
            { data: pendingAbs }
        ] = await Promise.all([
            supabaseClient
                .from('griglie_turni')
                .select('id, data_lunedi, pubblicato, dati_griglia')
                .eq('azienda_id', activeAziendaId)
                .neq('data_lunedi', '1970-01-01')
                .order('data_lunedi', { ascending: false })
                .limit(12),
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
                .limit(15),
            supabaseClient
                .from('assenze_globali')
                .select('*')
                .eq('azienda_id', activeAziendaId)
                .eq('stato', 'IN ATTESA')
                .order('data_inizio', { ascending: true })
        ]);

        // --- 1. VISTA CONFERME TURNI ---
        if (confermeEl) {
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

            const weekOptionsHtml = (griglie || []).map(g => {
                const rawTitle = g.dati_griglia && g.dati_griglia._metadata_title && String(g.dati_griglia._metadata_title).trim();
                const title = rawTitle || `Settimana del ${new Date(g.data_lunedi).toLocaleDateString('it-IT')}`;
                const statusBadge = g.pubblicato ? ' 🟢' : ' (bozza)';
                const sel = g.data_lunedi === activeWeekDate ? 'selected' : '';
                return `<option value="${esc(g.data_lunedi)}" ${sel}>${esc(title)}${statusBadge}</option>`;
            }).join('');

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
                        ${dubbioEntries.map(d => `<button type="button" class="boss-app-dubbio-btn" data-cell-id="${esc(d.cellId)}" data-name="${esc(d.name)}" data-day-label="${esc(d.dayLabel)}" data-shift-label="${esc(d.shiftLabel)}" style="display:inline-flex; align-items:center; gap:5px; background:#fef3c7; color:#92400e; border:1.5px dashed #f59e0b; border-radius:999px; padding:6px 12px; font-size:12.5px; font-weight:700; cursor:pointer;">❓ ${esc(d.name)} · ${esc(d.dayLabel.slice(0, 3))} ${esc(d.shiftLabel)} ▾</button>`).join('')}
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
                    const modal = document.getElementById('boss-dubbio-modal');
                    const info = document.getElementById('dubbio-modal-info');
                    if (!modal || !info || !selectedGrid) return;
                    pendingDubbioCtx = {
                        aziendaId: activeAziendaId,
                        grid: selectedGrid,
                        cellId: btn.dataset.cellId,
                        name: btn.dataset.name,
                        dayLabel: btn.dataset.dayLabel,
                        shiftLabel: btn.dataset.shiftLabel
                    };
                    info.innerHTML = `<strong>${esc(pendingDubbioCtx.name)}</strong><br>${esc(pendingDubbioCtx.shiftLabel)} · ${esc(pendingDubbioCtx.dayLabel)}`;
                    modal.style.display = 'flex';
                });
            });

            const dModal = document.getElementById('boss-dubbio-modal');
            if (dModal && !dModal.dataset.bound) {
                dModal.dataset.bound = '1';
                document.getElementById('dubbio-confirm-btn')?.addEventListener('click', () => resolveBossDubbio('confirm'));
                document.getElementById('dubbio-remove-btn')?.addEventListener('click', () => resolveBossDubbio('remove'));
                document.getElementById('dubbio-cancel-btn')?.addEventListener('click', closeBossDubbioModal);
                dModal.addEventListener('click', (e) => {
                    if (e.target === dModal) closeBossDubbioModal();
                });
            }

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
            const pendingCount = (pendingAbs || []).length;
            absBadge.textContent = pendingCount > 99 ? '99+' : String(pendingCount);
            absBadge.style.display = pendingCount > 0 ? 'flex' : 'none';
        }
        if (assenzeEl) {
            const absHtml = (pendingAbs && pendingAbs.length > 0)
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
