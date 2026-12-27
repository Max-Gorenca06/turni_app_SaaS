// Modulo Gestionale Timbrature e Registro Presenze
import { getSupabaseClient } from '../config.js';
import { exportTimbratureToExcel } from './export.js';

export async function autoCloseStaleShifts() {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient) return 0;
    try {
        const { data } = await supabaseClient.rpc('auto_close_stale_timbrature', {
            p_max_hours: 14,
            p_default_shift_hours: 8
        });
        return data || 0;
    } catch (_) {
        return 0;
    }
}

export async function fetchActiveTimbrature(aziendaId) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) return { active: [], history: [] };

    try {
        await autoCloseStaleShifts();
        const { data, error } = await supabaseClient
            .from('timbrature')
            .select('*')
            .eq('azienda_id', aziendaId)
            .order('ingresso', { ascending: false });

        if (error) throw error;

        const active = (data || []).filter(t => !t.uscita);
        const history = (data || []).filter(t => t.uscita);
        return { active, history, all: data || [] };
    } catch (err) {
        console.error("Errore caricamento timbrature:", err);
        return { active: [], history: [], all: [], error: err };
    }
}

export async function generateMonthlyReport(aziendaId, nomeAzienda, yearMonthStr) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) return;

    try {
        const startDate = `${yearMonthStr}-01T00:00:00.000Z`;
        const [year, month] = yearMonthStr.split('-');
        const lastDay = new Date(year, month, 0).getDate();
        const endDate = `${yearMonthStr}-${lastDay}T23:59:59.999Z`;

        const { data, error } = await supabaseClient
            .from('timbrature')
            .select('*')
            .eq('azienda_id', aziendaId)
            .gte('ingresso', startDate)
            .lte('ingresso', endDate)
            .order('ingresso', { ascending: true });

        if (error) throw error;

        exportTimbratureToExcel(data, nomeAzienda, yearMonthStr);
    } catch (err) {
        console.error("Errore generazione report mensile:", err);
        alert("Impossibile generare il report mensile.");
    }
}

export async function caricaTimbratureDashboard(currentAziendaId) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !currentAziendaId) return;

    try {
        await autoCloseStaleShifts();
        const { data, error } = await supabaseClient
            .from('timbrature')
            .select('*')
            .eq('azienda_id', currentAziendaId)
            .order('ingresso', { ascending: false })
            .limit(50);

        const activeEl = document.getElementById('timbrature-active-list');
        const historyEl = document.getElementById('timbrature-history-body');

        if (error) {
            if (activeEl) {
                activeEl.innerHTML = `<span style="color:red">Tabella timbrature non trovata.</span>`;
            }
            return;
        }

        if (!data || data.length === 0) {
            if (activeEl) activeEl.innerHTML = 'Nessun dipendente attualmente a lavoro.';
            if (historyEl) historyEl.innerHTML = '<tr><td colspan="5" style="padding:10px;text-align:center;">Nessuna timbratura.</td></tr>';
            return;
        }

        let htmlActive = '';
        const active = data.filter(t => !t.uscita);
        if (active.length > 0) {
            active.forEach(t => {
                const ing = new Date(t.ingresso);
                htmlActive += `<div style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; display: flex; justify-content: space-between;">
                    <span style="font-weight: 600;">👤 ${t.nome_dipendente}</span>
                    <span style="color: #64748b;">Entrato alle ${ing.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>`;
            });
        } else {
            htmlActive = '<div style="color: #64748b; padding: 10px 0;">Nessun dipendente attualmente a lavoro.</div>';
        }
        if (activeEl) activeEl.innerHTML = htmlActive;

        let htmlHistory = '';
        data.forEach(t => {
            const d = new Date(t.ingresso);
            const dataStr = d.toLocaleDateString('it-IT');
            const ingStr = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
            let uscStr = "-";
            let oreTot = "-";
            if (t.uscita) {
                const u = new Date(t.uscita);
                uscStr = u.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
                if (t.chiusa_automaticamente) {
                    const noteTitle = (t.note_sistema || 'Chiusura automatica').replace(/"/g, '&quot;');
                    uscStr += ` <span title="${noteTitle}" style="background:#fef3c7;color:#d97706;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:700;">⚠️ Auto</span>`;
                }
                const diffHrs = (u - d) / (1000 * 60 * 60);
                oreTot = diffHrs.toFixed(2) + " h";
            }

            htmlHistory += `<tr style="border-bottom: 1px solid #f1f5f9;">
                <td style="padding: 10px; font-weight: 500;">${t.nome_dipendente}</td>
                <td style="padding: 10px; color: #64748b;">${dataStr}</td>
                <td style="padding: 10px; color: #10b981; font-weight: bold;">${ingStr}</td>
                <td style="padding: 10px; color: ${t.uscita ? '#ef4444' : '#94a3b8'}; font-weight: bold;">${uscStr}</td>
                <td style="padding: 10px; font-weight: 600;">${oreTot}</td>
            </tr>`;
        });

        if (historyEl) historyEl.innerHTML = htmlHistory;
    } catch (e) {
        console.error(e);
    }
}

const FIXED_IT_HOLIDAYS = new Set([
    '01-01', '01-06', '04-25', '05-01', '06-02',
    '08-15', '11-01', '12-08', '12-25', '12-26'
]);

function isHolidayOrSunday(d) {
    if (d.getDay() === 0) return true;
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return FIXED_IT_HOLIDAYS.has(`${mm}-${dd}`);
}

function splitShiftMinutes(startDate, endDate) {
    let totalMin = 0;
    let festiveMin = 0;
    let nightMin = 0;
    const cursor = new Date(startDate.getTime());
    cursor.setSeconds(0, 0);
    const endMs = endDate.getTime();
    while (cursor.getTime() < endMs) {
        const nextMs = Math.min(cursor.getTime() + 60000, endMs);
        const stepMin = (nextMs - cursor.getTime()) / 60000;
        totalMin += stepMin;
        const h = cursor.getHours();
        if (isHolidayOrSunday(cursor)) festiveMin += stepMin;
        if (h >= 22 || h < 6) nightMin += stepMin;
        cursor.setTime(nextMs);
    }
    return {
        totalHrs: totalMin / 60,
        festiveHrs: festiveMin / 60,
        nightHrs: nightMin / 60
    };
}

function csvCell(val) {
    const str = String(val ?? '');
    if (/[;"\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function fmtItNum(n) {
    return (Number(n) || 0).toFixed(2).replace('.', ',');
}

export async function generaReportTimbrature(currentAziendaId) {
    const supabaseClient = getSupabaseClient();
    const monthEl = document.getElementById('report-month');
    const monthStr = monthEl ? monthEl.value : '';
    if (!monthStr || !currentAziendaId || !supabaseClient) return;

    const btn = document.getElementById('btn-generate-report');
    const originalBtnText = btn ? btn.textContent : '';
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'Generazione...';
    }

    const [year, month] = monthStr.split('-').map(Number);
    const startDate = new Date(year, month - 1, 1).toISOString();
    const endDate = new Date(year, month, 1).toISOString();

    try {
        await autoCloseStaleShifts();
        const [{ data, error }, { data: staffData }] = await Promise.all([
            supabaseClient
                .from('timbrature')
                .select('*')
                .eq('azienda_id', currentAziendaId)
                .gte('ingresso', startDate)
                .lt('ingresso', endDate)
                .order('ingresso', { ascending: true }),
            supabaseClient
                .from('staff')
                .select('*')
                .eq('azienda_id', currentAziendaId)
        ]);

        if (error) throw error;
        if (!data || data.length === 0) {
            alert("Nessuna timbratura trovata per questo mese.");
            return;
        }

        const staffMap = {};
        if (staffData) {
            staffData.forEach(s => {
                if (s && s.name) staffMap[String(s.name).trim().toLowerCase()] = s;
            });
        }

        const report = {};
        const detailRows = [];

        data.forEach(t => {
            const nome = String(t.nome_dipendente || 'Sconosciuto').trim();
            const key = nome.toLowerCase();
            const dIng = new Date(t.ingresso);
            const dateIso = `${dIng.getFullYear()}-${String(dIng.getMonth() + 1).padStart(2, '0')}-${String(dIng.getDate()).padStart(2, '0')}`;
            const dateIt = dIng.toLocaleDateString('it-IT');
            const ingTime = dIng.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

            if (!t.uscita) {
                detailRows.push([dateIt, nome, ingTime, '-', '0,00', 'In corso'].map(csvCell).join(';'));
                return;
            }

            const dUsc = new Date(t.uscita);
            const uscTime = dUsc.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
            const split = splitShiftMinutes(dIng, dUsc);
            const note = t.chiusa_automaticamente ? 'Chiusura automatica' : '';

            detailRows.push([dateIt, nome, ingTime, uscTime, fmtItNum(split.totalHrs), note].map(csvCell).join(';'));

            if (!report[key]) {
                report[key] = {
                    nome,
                    days: new Set(),
                    turni: 0,
                    oreTotali: 0,
                    oreFestive: 0,
                    oreNotturne: 0,
                    autoClosed: 0
                };
            }

            report[key].days.add(dateIso);
            report[key].turni += 1;
            report[key].oreTotali += split.totalHrs;
            report[key].oreFestive += split.festiveHrs;
            report[key].oreNotturne += split.nightHrs;
            if (t.chiusa_automaticamente) report[key].autoClosed += 1;
        });

        const lines = [];
        lines.push(`RIEPILOGO MENSILE PRESENZE (${monthStr})`);
        lines.push([
            'Dipendente',
            'Reparto',
            'Contratto',
            'Giorni Lavorati',
            'Turni',
            'Ore Ordinarie',
            'Ore Festive/Dom',
            'Ore Notturne (22-06)',
            'Ore Totali',
            'Auto-Chiuse',
            'Paga Oraria (€)',
            'Costo Stimato (€)'
        ].map(csvCell).join(';'));

        let totalOre = 0;
        let totalFestive = 0;
        let totalNotturne = 0;
        let totalOrdinarie = 0;
        let totalAuto = 0;
        let totalCostoAzienda = 0;

        Object.values(report)
            .sort((a, b) => a.nome.localeCompare(b.nome, 'it'))
            .forEach(r => {
                const st = staffMap[r.nome.toLowerCase()] || {};
                const reparto = st.reparto || '-';
                const contratto = st.is_fisso ? 'Fisso' : 'A chiamata';
                const pagaOraria = parseFloat(st.paga_oraria ?? st.costo_orario ?? st.costo) || 0;
                const oreOrdinarie = Math.max(0, r.oreTotali - r.oreFestive);
                const costoTot = r.oreTotali * pagaOraria;

                totalOre += r.oreTotali;
                totalFestive += r.oreFestive;
                totalNotturne += r.oreNotturne;
                totalOrdinarie += oreOrdinarie;
                totalAuto += r.autoClosed;
                totalCostoAzienda += costoTot;

                lines.push([
                    r.nome,
                    reparto,
                    contratto,
                    r.days.size,
                    r.turni,
                    fmtItNum(oreOrdinarie),
                    fmtItNum(r.oreFestive),
                    fmtItNum(r.oreNotturne),
                    fmtItNum(r.oreTotali),
                    r.autoClosed,
                    fmtItNum(pagaOraria),
                    fmtItNum(costoTot)
                ].map(csvCell).join(';'));
            });

        lines.push([
            'TOTALE AZIENDA',
            '',
            '',
            '',
            '',
            fmtItNum(totalOrdinarie),
            fmtItNum(totalFestive),
            fmtItNum(totalNotturne),
            fmtItNum(totalOre),
            totalAuto,
            '',
            fmtItNum(totalCostoAzienda)
        ].map(csvCell).join(';'));

        lines.push('');
        lines.push(`DETTAGLIO GIORNALIERO TIMBRATURE (${monthStr})`);
        lines.push(['Data', 'Dipendente', 'Ingresso', 'Uscita', 'Ore', 'Note'].map(csvCell).join(';'));
        detailRows.forEach(r => lines.push(r));

        const csvContent = '\uFEFF' + lines.join('\r\n');
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Report_Consulente_${monthStr}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    } catch (e) {
        console.error(e);
        alert("Errore generazione report: " + e.message);
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.textContent = originalBtnText || 'Genera Report Excel';
        }
    }
}

if (typeof window !== 'undefined') {
    window.TurniTimbrature = {
        autoCloseStaleShifts,
        fetchActiveTimbrature,
        generateMonthlyReport,
        caricaTimbratureDashboard,
        generaReportTimbrature
    };
}
