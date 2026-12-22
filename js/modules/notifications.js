// Modulo Gestione Notifiche (Web Push + In-App + Supabase Realtime)
import { getSupabaseClient } from '../config.js';

export const PUBLIC_VAPID_KEY = 'BLAvFrPhZKkFEPt_3FAdMcPFB8aCYoF1TiJ354yaVzVuxHOcq_g6IHECTONm4j4fOBiLX4pwKy1ObLjKAjcYQE4';

export function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding)
        .replace(/-/g, '+')
        .replace(/_/g, '/');

    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

export async function triggerLocalOSNotification(title, body, url = './app_dipendente.html') {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;

    try {
        if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg && reg.showNotification) {
                await reg.showNotification(title, {
                    body,
                    icon: './assets/icons/icon-192.png',
                    badge: './assets/icons/icon-192.png',
                    vibrate: [150, 75, 150],
                    data: { url }
                });
                return;
            }
        }
        new Notification(title, { body });
    } catch (e) {
        console.warn("Impossibile mostrare notifica di sistema:", e);
    }
}

export async function sendWebPushToSubscriptions(subscriptions, { title, body, url = './app_dipendente.html' }) {
    if (!subscriptions || subscriptions.length === 0) return { sent: 0 };
    const supabaseClient = getSupabaseClient();

    const seenEndpoints = new Set();
    const validSubs = [];
    for (const row of subscriptions) {
        const sub = row.subscription || row;
        if (sub && sub.endpoint && !seenEndpoints.has(sub.endpoint)) {
            seenEndpoints.add(sub.endpoint);
            validSubs.push(sub);
        }
    }

    if (validSubs.length === 0) return { sent: 0 };

    if (supabaseClient && supabaseClient.functions) {
        try {
            const { data, error } = await supabaseClient.functions.invoke('send-push', {
                body: { subscriptions: validSubs, title, body, url }
            });
            if (!error && data && data.success) {
                return data;
            }
        } catch (err) {
            console.warn("Fallback da Edge Function a /api/send-push:", err);
        }
    }

    let sent = 0;
    await Promise.allSettled(
        validSubs.map(async (subscription) => {
            const resp = await fetch('/api/send-push', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subscription, title, body, url })
            });
            if (resp.ok) sent++;
        })
    );
    return { sent };
}

export async function sendWebPushToAdmin(aziendaId, { title, body, url = './app_dipendente.html' }) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId || !supabaseClient.functions) return { sent: 0 };

    try {
        const { data, error } = await supabaseClient.functions.invoke('send-push', {
            body: {
                aziendaId: String(aziendaId),
                destinatario: 'ADMIN',
                title,
                body,
                url
            }
        });
        if (!error && data) return data;
    } catch (err) {
        console.warn("Impossibile inviare push ad ADMIN:", err);
    }
    return { sent: 0 };
}

export async function subscribeAdminPush(aziendaId) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) throw new Error('Azienda non selezionata');
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        throw new Error('Questo browser non supporta le notifiche Push. Su iPhone aggiungi prima il sito alla schermata Home.');
    }

    if ('Notification' in window && Notification.permission === 'default') {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
            throw new Error('Devi consentire le notifiche nel popup del telefono.');
        }
    } else if ('Notification' in window && Notification.permission === 'denied') {
        throw new Error('Notifiche bloccate dalle impostazioni del browser. Riattivale dalle impostazioni del telefono.');
    }

    await navigator.serviceWorker.register('./sw.js');
    const registration = await navigator.serviceWorker.ready;

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
        subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY)
        });
    }

    const { error } = await supabaseClient.from('push_subscriptions').insert([{
        azienda_id: String(aziendaId),
        nome_dipendente: 'ADMIN',
        subscription
    }]);

    if (error) throw error;
    return subscription;
}

export async function notifyEmployees({
    aziendaId,
    destinatario = 'TUTTI',
    titolo,
    messaggio,
    tipo = 'info',
    url = './app_dipendente.html'
}) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) return;

    try {
        await supabaseClient.from('notifiche').insert([{
            azienda_id: aziendaId,
            destinatario,
            titolo,
            messaggio,
            tipo,
            letto: false
        }]);

        let query = supabaseClient
            .from('push_subscriptions')
            .select('subscription, nome_dipendente')
            .eq('azienda_id', String(aziendaId));

        if (destinatario !== 'TUTTI') {
            query = query.eq('nome_dipendente', destinatario);
        } else {
            query = query.neq('nome_dipendente', 'ADMIN');
        }

        const { data: subs } = await query;
        if (subs && subs.length > 0) {
            await sendWebPushToSubscriptions(subs, { title: titolo, body: messaggio, url });
        }
    } catch (err) {
        console.error("Errore invio notifica ai dipendenti:", err);
    }
}

export async function notifyAdminNewAbsence({
    aziendaId,
    nomeDipendente,
    dataInizio,
    dataFine,
    turno
}) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) return;

    const inizioStr = new Date(dataInizio).toLocaleDateString('it-IT');
    const fineStr = new Date(dataFine).toLocaleDateString('it-IT');
    const periodo = dataInizio === dataFine ? `per il ${inizioStr}` : `dal ${inizioStr} al ${fineStr}`;
    const titolo = `🏖️ Nuova richiesta da ${nomeDipendente}`;
    const messaggio = `${nomeDipendente} ha richiesto assenza (${turno}) ${periodo}.`;

    try {
        await supabaseClient.from('notifiche').insert([{
            azienda_id: aziendaId,
            destinatario: 'ADMIN',
            titolo,
            messaggio,
            tipo: 'nuova_richiesta',
            letto: false
        }]);

        await sendWebPushToAdmin(aziendaId, {
            title: titolo,
            body: messaggio,
            url: './app_dipendente.html'
        });
    } catch (err) {
        console.warn("Impossibile registrare notifica admin:", err);
    }
}

export async function notifyAdminShiftConfirmed({
    aziendaId,
    nomeDipendente,
    dataLunedi
}) {
    const supabaseClient = getSupabaseClient();
    if (!supabaseClient || !aziendaId) return;

    const settimanaStr = new Date(dataLunedi).toLocaleDateString('it-IT');
    const titolo = `✅ Turni confermati da ${nomeDipendente}`;
    const messaggio = `${nomeDipendente} ha visto e confermato i turni della settimana del ${settimanaStr}.`;

    try {
        await supabaseClient.from('notifiche').insert([{
            azienda_id: aziendaId,
            destinatario: 'ADMIN',
            titolo,
            messaggio,
            tipo: 'conferma_turni',
            letto: false
        }]);

        await sendWebPushToAdmin(aziendaId, {
            title: titolo,
            body: messaggio,
            url: './app_dipendente.html'
        });
    } catch (err) {
        console.warn("Impossibile notificare conferma turni al capo:", err);
    }
}

if (typeof window !== 'undefined') {
    window.TurniNotifications = {
        PUBLIC_VAPID_KEY,
        urlBase64ToUint8Array,
        notifyEmployees,
        notifyAdminNewAbsence,
        notifyAdminShiftConfirmed,
        subscribeAdminPush,
        sendWebPushToAdmin,
        triggerLocalOSNotification,
        sendWebPushToSubscriptions
    };
}
