// Modulo Riepilogo Rapido Capo (Mobile-First): Conferme Turni, Presenze Live, Assenze in Attesa, Push Capo
import { getSupabaseClient } from '../config.js';

let activeAziendaId = null;
let activeWeekDate = null;
let missingNamesCache = [];

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showInlineNotice(msg, color = '#10b981') {
    const el = document.getElementById('boss-overview-toast');
    if (!el) return;
    el.textContent = msg;
    el.style.color = color;
    el.style.display = 'block';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
        el.style.display = 'none';
    }, 3500);
}

export function isBossOverviewOpen() {
    const modal = document.getElementById('boss-overview-modal');
    return Boolean(modal && modal.style.display === 'flex');
}

export async function openBossOverview(aziendaId, dataLunedi = null) {
    activeAziendaId = aziendaId || activeAziendaId;
    activeWeekDate = dataLunedi || activeWeekDate;

    const modal = document.getElementById('boss-overview-modal');
    if (!modal) return;
    modal.style.display = 'flex';

    // Assicura chiusura sul bottone X o backdrop
    const closeBtn = document.getElementById('close-boss-overview-modal');
    if (closeBtn && !closeBtn.dataset.bound) {
        closeBtn.dataset.bound = '1';
        closeBtn.addEventListener('click', () => {
            modal.style.display = 'none';
        });
    }
    if (!modal.dataset.bound) {
        modal.dataset.bound = '1';
        modal.addEventListener('click', (e) => {
            if (e.target === modal) modal.style.display = 'none';
        });
    }

    const refreshBtn = document.getElementById('boss-refresh-btn');
    if (refreshBtn && !refreshBtn.dataset.bound) {
        refreshBtn.dataset.bound = '1';
        refreshBtn.addEventListener('click', () => refreshBossOverview());
    }

    await refreshBossOverview();
}

export async function refreshBossOverview(overrideWeekDate = null) {
    const supabaseClient = getSupabaseClient();
    const container = document.getElementById('boss-overview-body');
    if (!supabaseClient || !activeAziendaId || !container) return;

    if (overrideWeekDate) activeWeekDate = overrideWeekDate;

    container.innerHTML = '<div style="text-align:center; padding:32px; color:#64748b; font-size:14px;">Caricamento riepilogo in corso...</div>';

    try {
        // Carica settimane pubblicate + settimana selezionata, timbrature attive e assenze in attesa
        const [
            { data: griglie },
            { data: activeShifts },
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
                .from('assenze_globali')
                .select('*')
                .eq('azienda_id', activeAziendaId)
                .eq('stato', 'IN ATTESA')
                .order('data_inizio', { ascending: true })
        ]);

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

        // Estrai i dipendenti unici assegnati nella settimana scelta
        const assignedSet = new Set();
        if (selectedGrid && selectedGrid.dati_griglia) {
            for (const [key, arr] of Object.entries(selectedGrid.dati_griglia)) {
                if (key.startsWith('_metadata') || !Array.isArray(arr)) continue;
                arr.forEach(p => {
                    if (p && p.name && p.name.trim()) {
                        assignedSet.add(p.name.trim());
                    }
                });
            }
        }
        const assignedStaff = Array.from(assignedSet).sort((a, b) => a.localeCompare(b, 'it'));

        // Carica le conferme per questa settimana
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
        confermeRows.forEach(r => {
            confermeMap[r.nome_dipendente] = r.confermato_il;
        });

        const confirmedList = [];
        const missingList = [];
        assignedStaff.forEach(name => {
            if (confermeMap[name]) {
                confirmedList.push({ name, at: confermeMap[name] });
            } else {
                missingList.push(name);
            }
        });
        // Aggiunge eventuali conferme di persone non più in griglia
        confermeRows.forEach(r => {
            if (!assignedSet.has(r.nome_dipendente)) {
                confirmedList.push({ name: r.nome_dipendente, at: r.confermato_il });
            }
        });
        missingNamesCache = missingList;

        const totalAssigned = assignedStaff.length;
        const totalConfirmed = assignedStaff.filter(n => Boolean(confermeMap[n])).length;
        const pct = totalAssigned > 0 ? Math.round((totalConfirmed / totalAssigned) * 100) : 0;

        // Stato notifiche Push del capo su questo dispositivo
        let pushAlreadyActive = false;
        if ('serviceWorker' in navigator && 'PushManager' in window) {
            try {
                const reg = await navigator.serviceWorker.getRegistration();
                if (reg) {
                    const sub = await reg.pushManager.getSubscription();
                    if (sub && Notification.permission === 'granted') pushAlreadyActive = true;
                }
            } catch (_) {}
        }
        const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
        const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

        // Selettore settimana
        const weekOptionsHtml = (griglie || []).map(g => {
            const label = `${new Date(g.data_lunedi).toLocaleDateString('it-IT')} ${g.pubblicato ? '🟢' : '(bozza)'}`;
            const sel = g.data_lunedi === activeWeekDate ? 'selected' : '';
            return `<option value="${esc(g.data_lunedi)}" ${sel}>Settimana del ${label}</option>`;
        }).join('');

        // Sezione 1: Notifiche Capo
        let pushSectionHtml = '';
        if (pushAlreadyActive) {
            pushSectionHtml = `
                <div style="background:#dcfce7; border:1px solid #86efac; border-radius:12px; padding:12px 14px; display:flex; align-items:center; gap:10px; font-size:13px; color:#166534; font-weight:600;">
                    <span style="font-size:18px;">🔔</span>
                    <span>Notifiche attive su questo dispositivo: riceverai un avviso appena un dipendente conferma i turni o chiede un'assenza.</span>
                </div>
            `;
        } else if (isIOS && !isStandalone) {
            pushSectionHtml = `
                <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:12px; padding:12px 14px; font-size:13px; color:#1e3a8a; line-height:1.45;">
                    <strong>🔔 Ricevi notifiche sul tuo iPhone:</strong> tocca <em>Condividi</em> in Safari → <em>Aggiungi alla schermata Home</em>, poi riapri dall'icona per attivarle.
                </div>
            `;
        } else {
            pushSectionHtml = `
                <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:12px; padding:12px 14px; display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;">
                    <div style="font-size:13px; color:#1e3a8a; flex:1; min-width:180px;">
                        <strong>🔔 Avvisi sul telefono:</strong> attiva le notifiche per sapere subito chi conferma i turni.
                    </div>
                    <button id="boss-enable-push-btn" type="button" style="background:#2563eb; color:white; border:none; border-radius:10px; padding:9px 14px; font-size:13px; font-weight:700; cursor:pointer; white-space:nowrap;">Attiva Ora</button>
                </div>
            `;
        }

        // Sezione 2: Conferme Turni
        const confirmedHtml = confirmedList.length > 0
            ? confirmedList.map(c => {
                const d = new Date(c.at);
                const when = `${d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
                return `<span style="display:inline-flex; align-items:center; gap:5px; background:#dcfce7; color:#166534; border:1px solid #bbf7d0; border-radius:999px; padding:4px 10px; font-size:12px; font-weight:600;">✅ ${esc(c.name)} <small style="font-weight:400; color:#15803d;">${when}</small></span>`;
            }).join('')
            : '<div style="font-size:13px; color:#64748b;">Nessuna conferma ancora ricevuta.</div>';

        const missingHtml = missingList.length > 0
            ? missingList.map(name => `<span style="display:inline-flex; align-items:center; gap:4px; background:#fef3c7; color:#92400e; border:1px solid #fde68a; border-radius:999px; padding:4px 10px; font-size:12px; font-weight:600;">⏳ ${esc(name)}</span>`).join('')
            : (totalAssigned > 0 ? '<div style="font-size:13px; color:#166534; font-weight:600;">🎉 Tutti hanno confermato i turni!</div>' : '<div style="font-size:13px; color:#64748b;">Nessun dipendente assegnato in questa settimana.</div>');

        // Sezione 3: Attualmente a lavoro
        const activeHtml = (activeShifts && activeShifts.length > 0)
            ? activeShifts.map(t => {
                const ing = new Date(t.ingresso);
                const timeStr = ing.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                return `
                    <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px solid #f1f5f9; font-size:14px;">
                        <span style="font-weight:600; color:#0f172a;">👤 ${esc(t.nome_dipendente)}</span>
                        <span style="background:#dcfce7; color:#15803d; padding:3px 9px; border-radius:999px; font-size:12px; font-weight:600;">Entrato alle ${timeStr}</span>
                    </div>
                `;
            }).join('')
            : '<div style="font-size:13px; color:#64748b; padding:6px 0;">Nessuno risulta timbrato in entrata al momento.</div>';

        // Sezione 4: Assenze in attesa
        const absHtml = (pendingAbs && pendingAbs.length > 0)
            ? pendingAbs.map(a => {
                const startStr = new Date(a.data_inizio).toLocaleDateString('it-IT');
                const endStr = new Date(a.data_fine).toLocaleDateString('it-IT');
                const periodo = a.data_inizio === a.data_fine ? startStr : `${startStr} - ${endStr}`;
                return `
                    <div style="background:#fff; border:1px solid #e2e8f0; border-radius:12px; padding:12px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap;">
                        <div>
                            <div style="font-weight:700; font-size:14px; color:#0f172a;">${esc(a.nome_dipendente)}</div>
                            <div style="font-size:12px; color:#64748b;">📅 ${periodo} • ${esc(a.turno_specifico || 'TUTTI')}${a.motivo ? ` — "${esc(a.motivo)}"` : ''}</div>
                        </div>
                        <div style="display:flex; gap:6px;">
                            <button type="button" class="boss-abs-btn" data-id="${esc(a.id)}" data-status="APPROVATA" style="background:#10b981; color:white; border:none; border-radius:8px; padding:7px 11px; font-size:12px; font-weight:700; cursor:pointer;">✅ Approva</button>
                            <button type="button" class="boss-abs-btn" data-id="${esc(a.id)}" data-status="RIFIUTATA" style="background:#ef4444; color:white; border:none; border-radius:8px; padding:7px 11px; font-size:12px; font-weight:700; cursor:pointer;">❌ Rifiuta</button>
                        </div>
                    </div>
                `;
            }).join('')
            : '<div style="font-size:13px; color:#64748b; padding:6px 0;">Nessuna richiesta in attesa di risposta.</div>';

        container.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:16px;">
                ${pushSectionHtml}

                <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:16px; padding:16px;">
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; margin-bottom:12px;">
                        <h3 style="margin:0; font-size:16px; color:#0f172a;">✅ Conferme Lettura Turni</h3>
                        ${weekOptionsHtml ? `<select id="boss-week-select" style="padding:6px 10px; border-radius:8px; border:1px solid #cbd5e1; font-size:13px; background:#f8fafc;">${weekOptionsHtml}</select>` : ''}
                    </div>

                    <div style="display:flex; justify-content:space-between; font-size:13px; font-weight:700; color:#334155; margin-bottom:6px;">
                        <span>${totalConfirmed} su ${totalAssigned} hanno confermato</span>
                        <span>${pct}%</span>
                    </div>
                    <div style="width:100%; height:10px; background:#e2e8f0; border-radius:999px; overflow:hidden; margin-bottom:14px;">
                        <div style="width:${pct}%; height:100%; background:${pct === 100 && totalAssigned > 0 ? '#10b981' : '#3b82f6'}; border-radius:999px; transition:width 0.3s;"></div>
                    </div>

                    <div style="font-size:12px; font-weight:700; color:#15803d; text-transform:uppercase; margin-bottom:6px;">Confermati (${confirmedList.length})</div>
                    <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">${confirmedHtml}</div>

                    <div style="font-size:12px; font-weight:700; color:#b45309; text-transform:uppercase; margin-bottom:6px;">Mancano ancora (${missingList.length})</div>
                    <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:14px;">${missingHtml}</div>

                    <div style="display:flex; gap:8px; flex-wrap:wrap;">
                        ${missingList.length > 0 ? `<button id="boss-remind-missing-btn" type="button" style="flex:1; min-width:160px; background:#f59e0b; color:white; border:none; border-radius:10px; padding:10px 14px; font-size:13px; font-weight:700; cursor:pointer;">🔔 Sollecita chi manca (${missingList.length})</button>` : ''}
                        ${confirmedList.length > 0 ? `<button id="boss-reset-confirms-btn" type="button" style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:10px; padding:10px 14px; font-size:13px; font-weight:600; cursor:pointer;">🔄 Resetta conferme</button>` : ''}
                    </div>
                </div>

                <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:16px; padding:16px;">
                    <h3 style="margin:0 0 10px; font-size:16px; color:#0f172a;">🟢 A lavoro adesso (${(activeShifts || []).length})</h3>
                    ${activeHtml}
                </div>

                <div style="background:#ffffff; border:1px solid #e2e8f0; border-radius:16px; padding:16px;">
                    <h3 style="margin:0 0 10px; font-size:16px; color:#0f172a;">🏖️ Richieste assenze in attesa (${(pendingAbs || []).length})</h3>
                    ${absHtml}
                </div>
            </div>
        `;

        // Bind eventi dinamici
        document.getElementById('boss-week-select')?.addEventListener('change', (e) => {
            refreshBossOverview(e.target.value);
        });

        document.getElementById('boss-enable-push-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.textContent = 'Attivazione...';
            try {
                if (window.TurniNotifications && window.TurniNotifications.subscribeAdminPush) {
                    await window.TurniNotifications.subscribeAdminPush(activeAziendaId);
                    showInlineNotice('✅ Notifiche Capo attivate su questo dispositivo!', '#10b981');
                    refreshBossOverview();
                }
            } catch (err) {
                showInlineNotice(err.message || 'Errore attivazione notifiche', '#ef4444');
                btn.disabled = false;
                btn.textContent = 'Attiva Ora';
            }
        });

        document.getElementById('boss-remind-missing-btn')?.addEventListener('click', async (e) => {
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
            showInlineNotice(`🔔 Sollecito inviato a ${sent} dipendenti!`, '#10b981');
            btn.disabled = false;
            btn.textContent = `🔔 Sollecita chi manca (${missingNamesCache.length})`;
        });

        document.getElementById('boss-reset-confirms-btn')?.addEventListener('click', async () => {
            if (!activeWeekDate) return;
            if (!confirm('Vuoi resettare tutte le conferme di questa settimana? I dipendenti dovranno riconfermare dopo eventuali modifiche.')) return;
            const { error } = await supabaseClient
                .from('conferme_turni')
                .delete()
                .eq('azienda_id', activeAziendaId)
                .eq('data_lunedi', activeWeekDate);
            if (error) {
                showInlineNotice('Errore reset conferme: ' + error.message, '#ef4444');
            } else {
                showInlineNotice('🔄 Conferme resettate.', '#3b82f6');
                refreshBossOverview();
            }
        });

        container.querySelectorAll('.boss-abs-btn').forEach(btn => {
            btn.addEventListener('click', async () => {
                const absId = btn.dataset.id;
                const newStatus = btn.dataset.status;
                if (typeof window.gestisciAssenza === 'function') {
                    await window.gestisciAssenza(absId, newStatus);
                    refreshBossOverview();
                } else {
                    const { error } = await supabaseClient
                        .from('assenze_globali')
                        .update({ stato: newStatus })
                        .eq('id', absId)
                        .eq('azienda_id', activeAziendaId);
                    if (!error) {
                        showInlineNotice(`Richiesta ${newStatus.toLowerCase()}!`, '#10b981');
                        refreshBossOverview();
                    }
                }
            });
        });
    } catch (err) {
        console.error('Errore Riepilogo Capo:', err);
        container.innerHTML = `<div style="color:#ef4444; text-align:center; padding:24px;">Errore caricamento riepilogo: ${esc(err.message || err)}</div>`;
    }
}

if (typeof window !== 'undefined') {
    window.TurniBossOverview = {
        openBossOverview,
        refreshBossOverview,
        isBossOverviewOpen
    };
}
