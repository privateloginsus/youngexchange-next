// YoungExchange: aggiorna ye_prices (EUR per 1 unità) con l'ultimo prezzo pubblico Kraken,
// chiamando la funzione esistente ye_set_price(p_currency, p_eur_rate) con la service role.
// Nessuna modifica allo schema: se la funzione non gira, restano i valori già presenti in ye_prices.
//
// Chiamanti ammessi:
//  - pianificazione: header "x-cron-secret" uguale al secret YE_PRICES_CRON_SECRET
//    (Supabase Dashboard → Integrations → Cron → nuovo job "Supabase Edge Function",
//     POST ye-update-prices ogni minuto, con l'header x-cron-secret);
//  - amministratore dal pannello (JWT verificato con is_youngexchange_admin).
// Deploy: supabase functions deploy ye-update-prices --no-verify-jwt
//         supabase secrets set YE_PRICES_CRON_SECRET=<valore casuale lungo>
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://youngexchange.eu",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const respond = (status: number, payload: Record<string, unknown>) =>
  new Response(JSON.stringify(payload), { status, headers });

// Valute convertibili nel sito (ye-operazioni.js) → coppia Kraken in EUR.
const PAIRS: Record<string, string> = {
  BTC: "XBTEUR", ETH: "ETHEUR", USDT: "USDTEUR", BNB: "BNBEUR", SOL: "SOLEUR", XRP: "XRPEUR", DOGE: "XDGEUR",
};

function safeEqual(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function krakenLast(pair: string): Promise<number> {
  const res = await fetch(`https://api.kraken.com/0/public/Ticker?pair=${pair}`, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = await res.json();
  if (Array.isArray(body?.error) && body.error.length) throw new Error(body.error.join(", "));
  const ticker = (body?.result ? Object.values(body.result)[0] : undefined) as { c?: string[] } | undefined;
  const price = Number(ticker?.c?.[0]);
  if (!Number.isFinite(price) || price <= 0) throw new Error("prezzo non valido");
  return price;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return respond(405, { ok: false, error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRole = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = Deno.env.get("YE_PRICES_CRON_SECRET") || "";
  if (!url || !anon || !serviceRole) return respond(503, { ok: false, error: "Server configuration unavailable" });

  const fromCron = safeEqual(request.headers.get("x-cron-secret") || "", cronSecret);
  if (!fromCron) {
    const bearer = request.headers.get("Authorization") || "";
    if (!/^Bearer\s+\S+$/i.test(bearer)) return respond(401, { ok: false, error: "Authentication required" });
    const token = bearer.replace(/^Bearer\s+/i, "").trim();
    const caller = createClient(url, anon, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: identity, error: authError } = await caller.auth.getUser(token);
    if (authError || !identity.user) return respond(401, { ok: false, error: "Invalid session" });
    const { data: allowed, error: permissionError } = await caller.rpc("is_youngexchange_admin");
    if (permissionError || allowed !== true) return respond(403, { ok: false, error: "Admin permission required" });
  }

  const service = createClient(url, serviceRole, { auth: { persistSession: false, autoRefreshToken: false } });
  const prices: Record<string, number> = {};
  const failed: string[] = [];
  await Promise.all(Object.entries(PAIRS).map(async ([currency, pair]) => {
    try {
      const rate = await krakenLast(pair);
      const { error } = await service.rpc("ye_set_price", { p_currency: currency, p_eur_rate: rate });
      if (error) throw error;
      prices[currency] = rate;
    } catch (error) {
      console.warn(`[ye-update-prices] ${currency}:`, error instanceof Error ? error.message : error);
      failed.push(currency);
    }
  }));
  if (!Object.keys(prices).length) return respond(502, { ok: false, error: "Nessun prezzo aggiornato", failed });
  return respond(200, { ok: true, prices, failed, at: new Date().toISOString() });
});
