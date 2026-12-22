// Supabase Edge Function: ye-device-2fa
// Verifica a due passaggi per nuovo conto / nuovo dispositivo: codice via email, poi codice via SMS.
// Il controllo vero e' nel database (script sicurezza_2fa_dispositivi.sql): qui si generano e si spediscono i codici.
// Impostazioni: "Verify JWT" SPENTO (la funzione controlla da sola l'utente con il suo token).
// Segreti (Edge Functions -> Secrets):
//   SMTP_HOST, SMTP_PORT (usa 465), SMTP_USER, SMTP_PASS, SMTP_FROM
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, e TWILIO_MESSAGING_SERVICE_SID oppure TWILIO_FROM
//   facoltativi: SMS_ALLOWED_PREFIXES (default +39,+1,+33,+49,+44,+34,+41), TWOFA_PEPPER (testo casuale lungo)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "content-type": "application/json" } });
const env = (k: string) => Deno.env.get(k) || "";
const admin = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });

type Lang = "it" | "en" | "fr" | "de" | "es";
const LANGS: Lang[] = ["it", "en", "fr", "de", "es"];
type MailText = {
  subject: string;
  title: string;
  lead: [string, string];
  mins: (m: number) => string;
  expires: (minsHtml: string) => string;
  warn: string;
  footer: string;
  text: (c: string, m: number) => string;
};
const MAIL: Record<Lang, MailText> = {
  it: {
    subject: "Il tuo codice di verifica YoungExchange",
    title: "Verifica il tuo accesso",
    lead: ["Qualcuno sta cercando di accedere al tuo conto da un nuovo dispositivo.", "Usa il codice qui sotto per continuare."],
    mins: (m) => (m === 1 ? "1 minuto" : `${m} minuti`),
    expires: (x) => `Il codice scade tra ${x}.`,
    warn: "Se non sei stato tu, ignora questa email e cambia subito la password. YoungExchange non ti chiede mai questo codice per telefono, email o chat.",
    footer: "Non rispondere a questa email automatica.",
    text: (c, m) => `Il tuo codice di verifica è ${c}.\nVale ${MAIL.it.mins(m)}.\n\n${MAIL.it.warn}`,
  },
  en: {
    subject: "Your YoungExchange verification code",
    title: "Verify your sign-in",
    lead: ["Someone is trying to sign in to your account from a new device.", "Use the code below to continue."],
    mins: (m) => (m === 1 ? "1 minute" : `${m} minutes`),
    expires: (x) => `The code expires in ${x}.`,
    warn: "If this wasn't you, ignore this email and change your password now. YoungExchange never asks for this code by phone, email or chat.",
    footer: "Please do not reply to this automated email.",
    text: (c, m) => `Your verification code is ${c}.\nIt is valid for ${MAIL.en.mins(m)}.\n\n${MAIL.en.warn}`,
  },
  fr: {
    subject: "Votre code de vérification YoungExchange",
    title: "Vérifiez votre connexion",
    lead: ["Quelqu'un tente d'accéder à votre compte depuis un nouvel appareil.", "Utilisez le code ci-dessous pour continuer."],
    mins: (m) => (m === 1 ? "1 minute" : `${m} minutes`),
    expires: (x) => `Le code expire dans ${x}.`,
    warn: "Si ce n'est pas vous, ignorez cet e-mail et changez immédiatement votre mot de passe. YoungExchange ne vous demande jamais ce code par téléphone, e-mail ou chat.",
    footer: "Merci de ne pas répondre à cet e-mail automatique.",
    text: (c, m) => `Votre code de vérification est ${c}.\nIl est valable ${MAIL.fr.mins(m)}.\n\n${MAIL.fr.warn}`,
  },
  de: {
    subject: "Ihr YoungExchange-Bestätigungscode",
    title: "Bestätigen Sie Ihre Anmeldung",
    lead: ["Jemand versucht, sich von einem neuen Gerät aus bei Ihrem Konto anzumelden.", "Verwenden Sie den folgenden Code, um fortzufahren."],
    mins: (m) => (m === 1 ? "1 Minute" : `${m} Minuten`),
    expires: (x) => `Der Code läuft in ${x} ab.`,
    warn: "Wenn Sie das nicht waren, ignorieren Sie diese E-Mail und ändern Sie sofort Ihr Passwort. YoungExchange fragt diesen Code nie per Telefon, E-Mail oder Chat ab.",
    footer: "Bitte antworten Sie nicht auf diese automatische E-Mail.",
    text: (c, m) => `Ihr Bestätigungscode lautet ${c}.\nEr ist ${MAIL.de.mins(m)} gültig.\n\n${MAIL.de.warn}`,
  },
  es: {
    subject: "Su código de verificación de YoungExchange",
    title: "Verifique su acceso",
    lead: ["Alguien está intentando acceder a su cuenta desde un nuevo dispositivo.", "Utilice el código que aparece a continuación para continuar."],
    mins: (m) => (m === 1 ? "1 minuto" : `${m} minutos`),
    expires: (x) => `El código caduca en ${x}.`,
    warn: "Si no fue usted, ignore este correo y cambie su contraseña de inmediato. YoungExchange nunca le pide este código por teléfono, correo o chat.",
    footer: "No responda a este correo automático.",
    text: (c, m) => `Su código de verificación es ${c}.\nEs válido durante ${MAIL.es.mins(m)}.\n\n${MAIL.es.warn}`,
  },
};
const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// Layout a tabelle con stili inline (compatibile Gmail/Outlook), come anteprima-email-codice-verifica.html.
function mailHtml(lang: Lang, code: string, minutes: number): string {
  const t = MAIL[lang];
  const F = "font-family:Arial,sans-serif;";
  return `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="dark">
<title>${escHtml(t.subject)}</title>
</head>
<body style="margin:0;padding:0;background:#06100b;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;background:#06100b;">
<tr>
<td align="center" style="padding:32px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;max-width:520px;background:#0e1a14;border:1px solid #1d3a2a;border-radius:16px;overflow:hidden;">
<tr>
<td style="padding:28px 32px 20px 32px;border-bottom:1px solid #15271c;">
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:separate;">
<tr>
<td style="width:36px;height:36px;background:#0d2117;border:1px solid #28e08a;border-radius:9px;text-align:center;vertical-align:middle;${F}font-size:18px;font-weight:700;color:#28e08a;">Y</td>
<td style="padding-left:10px;${F}font-size:18px;font-weight:700;color:#ffffff;">Young<span style="color:#28e08a;">Exchange</span></td>
</tr>
</table>
</td>
</tr>
<tr>
<td style="padding:28px 32px 4px 32px;text-align:center;${F}">
<div style="font-size:20px;font-weight:700;color:#ffffff;">${escHtml(t.title)}</div>
<div style="font-size:14px;color:#9db3a7;margin-top:6px;line-height:1.5;">${escHtml(t.lead[0])}<br>${escHtml(t.lead[1])}</div>
</td>
</tr>
<tr>
<td style="padding:22px 32px 6px 32px;text-align:center;">
<table role="presentation" cellpadding="0" cellspacing="0" align="center" style="border-collapse:separate;background:#081a11;border:1px solid #1d3a2a;border-radius:12px;">
<tr>
<td style="padding:18px 36px;font-family:'Courier New',monospace;font-size:34px;font-weight:700;letter-spacing:10px;color:#28e08a;">${escHtml(code)}</td>
</tr>
</table>
</td>
</tr>
<tr>
<td style="padding:10px 32px 0 32px;text-align:center;${F}font-size:13px;color:#6f8a7c;">${t.expires(`<strong style="color:#c8ead7;">${escHtml(t.mins(minutes))}</strong>`)}</td>
</tr>
<tr>
<td style="padding:24px 32px 0 32px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:separate;background:#190f0f;border:1px solid #3a1d1d;border-radius:10px;">
<tr>
<td style="padding:14px 16px;${F}font-size:12.5px;line-height:1.5;color:#e0b8b8;">${escHtml(t.warn)}</td>
</tr>
</table>
</td>
</tr>
<tr>
<td style="padding:26px 32px 28px 32px;text-align:center;${F}font-size:11.5px;color:#5c7568;">&copy; ${new Date().getUTCFullYear()} YoungExchange<br>${escHtml(t.footer)}</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}
const SMS: Record<Lang, (c: string) => string> = {
  it: (c) => `YoungExchange: il tuo codice è ${c}. Vale 5 minuti. Non condividerlo con nessuno.`,
  en: (c) => `YoungExchange: your code is ${c}. Valid for 5 minutes. Do not share it with anyone.`,
  fr: (c) => `YoungExchange : votre code est ${c}. Valable 5 minutes. Ne le partagez avec personne.`,
  de: (c) => `YoungExchange: Ihr Code lautet ${c}. 5 Minuten gültig. Geben Sie ihn niemandem weiter.`,
  es: (c) => `YoungExchange: su código es ${c}. Válido 5 minutos. No lo comparta con nadie.`,
};

async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function newCode(): string {
  const a = new Uint32Array(1);
  let n = 0;
  do { crypto.getRandomValues(a); n = a[0]; } while (n >= 4294000000); // evita distorsioni statistiche
  return String(n % 1000000).padStart(6, "0");
}
const codeHash = (code: string, uid: string, channel: string, dev: string) =>
  sha256hex(`${code}:${uid}:${channel}:${dev}:${env("TWOFA_PEPPER")}`);

function deviceLabel(ua: string): string {
  const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const o = /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return o ? `${b} su ${o}` : b;
}
const maskEmail = (e: string) => { const [u, d] = e.split("@"); return `${(u || "").slice(0, 1)}***@${d || ""}`; };
const maskPhone = (p: string) => `${p.slice(0, 3)} ••• •••${p.slice(-3)}`;

function normalizePhone(raw: string): string | null {
  const p = raw.replace(/[\s().-]/g, "");
  if (!/^\+[1-9][0-9]{7,14}$/.test(p)) return null;
  const allowed = (env("SMS_ALLOWED_PREFIXES") || "+39,+1,+33,+49,+44,+34,+41").split(",").map((x) => x.trim()).filter(Boolean);
  return allowed.some((x) => p.startsWith(x)) ? p : "";
}

async function sendMail(to: string, subject: string, text: string, html: string): Promise<void> {
  const host = env("SMTP_HOST"), user = env("SMTP_USER"), pass = env("SMTP_PASS");
  if (!host || !user || !pass) throw new Error("mail_not_configured");
  const port = Number(env("SMTP_PORT") || "465");
  const client = new SMTPClient({ connection: { hostname: host, port, tls: port === 465, auth: { username: user, password: pass } } });
  try {
    await client.send({ from: env("SMTP_FROM") || user, to, subject, content: text, html });
  } finally {
    try { await client.close(); } catch { /* ignora */ }
  }
}
async function sendSms(to: string, text: string): Promise<void> {
  const sid = env("TWILIO_ACCOUNT_SID"), tok = env("TWILIO_AUTH_TOKEN"), svc = env("TWILIO_MESSAGING_SERVICE_SID"), from = env("TWILIO_FROM");
  if (!sid || !tok || (!svc && !from)) throw new Error("sms_not_configured");
  const p = new URLSearchParams({ To: to, Body: text });
  if (svc) p.set("MessagingServiceSid", svc); else p.set("From", from);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { authorization: "Basic " + btoa(`${sid}:${tok}`), "content-type": "application/x-www-form-urlencoded" },
    body: p,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({} as { code?: number }));
    console.error("twilio_error", r.status, (j as { code?: number }).code); // niente numero ne codice nei log
    throw new Error("sms_failed");
  }
}

const rlStatus = (e: string) => (e === "cooldown" || e === "rate_limited" ? 429 : 200);

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  try {
    const jwt = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    const { data, error } = await admin.auth.getUser(jwt);
    const user = data?.user;
    if (error || !user) return json({ ok: false, error: "unauthorized" }, 401);
    if (!user.email_confirmed_at || !user.email) return json({ ok: false, error: "email_not_confirmed" }, 403);

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const action = String(body.action || "");
    const token = String(body.device_token || "");
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) return json({ ok: false, error: "bad_device" }, 400);
    const dev = await sha256hex(token);
    const lang: Lang = LANGS.includes(body.lang as Lang) ? (body.lang as Lang) : "it";
    const label = deviceLabel(req.headers.get("user-agent") || "");
    const remember = body.remember !== false;

    if (action === "send_email") {
      const EMAIL_TTL_SECONDS = 600;
      const code = newCode();
      const { data: r, error: e } = await admin.rpc("ye_2fa_issue", {
        p_user: user.id, p_hash: dev, p_channel: "email", p_destination: user.email,
        p_code_hash: await codeHash(code, user.id, "email", dev), p_ttl_seconds: EMAIL_TTL_SECONDS, p_label: label,
      });
      if (e) { console.error("issue_email", e.message); return json({ ok: false, error: "server" }, 500); }
      if (!r?.ok) return json(r, rlStatus(r?.error));
      const minutes = Math.round(EMAIL_TTL_SECONDS / 60);
      try { await sendMail(user.email, MAIL[lang].subject, MAIL[lang].text(code, minutes), mailHtml(lang, code, minutes)); }
      catch (err) { console.error("mail_error", (err as Error).message); return json({ ok: false, error: "send_failed" }, 502); }
      return json({ ok: true, expires_in: EMAIL_TTL_SECONDS, cooldown: 45, to: maskEmail(user.email) });
    }

    if (action === "send_sms") {
      let phone = "";
      if (typeof body.phone === "string" && body.phone.trim()) {
        const n = normalizePhone(body.phone);
        if (n === null) return json({ ok: false, error: "invalid_phone" });
        if (n === "") return json({ ok: false, error: "country_not_supported" });
        const { data: sp, error: se } = await admin.rpc("ye_2fa_set_phone", { p_user: user.id, p_phone: n });
        if (se) { console.error("set_phone", se.message); return json({ ok: false, error: "server" }, 500); }
        if (!sp?.ok) return json(sp);
        phone = n;
      } else {
        const { data: row } = await admin.from("ye_user_phones").select("phone").eq("user_id", user.id).maybeSingle();
        phone = row?.phone || "";
        if (!phone) return json({ ok: false, error: "phone_required" });
      }
      const code = newCode();
      const { data: r, error: e } = await admin.rpc("ye_2fa_issue", {
        p_user: user.id, p_hash: dev, p_channel: "sms", p_destination: phone,
        p_code_hash: await codeHash(code, user.id, "sms", dev), p_ttl_seconds: 300, p_label: label,
      });
      if (e) { console.error("issue_sms", e.message); return json({ ok: false, error: "server" }, 500); }
      if (!r?.ok) return json(r, rlStatus(r?.error));
      try { await sendSms(phone, SMS[lang](code)); }
      catch (err) { console.error("sms_error", (err as Error).message); return json({ ok: false, error: "send_failed" }, 502); }
      return json({ ok: true, expires_in: 300, cooldown: 45, to: maskPhone(phone) });
    }

    if (action === "verify_email" || action === "verify_sms") {
      const code = String(body.code || "").replace(/\s/g, "");
      if (!/^\d{6}$/.test(code)) return json({ ok: false, error: "invalid_code_format" });
      const channel = action === "verify_email" ? "email" : "sms";
      const { data: r, error: e } = await admin.rpc("ye_2fa_check", {
        p_user: user.id, p_hash: dev, p_channel: channel, p_code_hash: await codeHash(code, user.id, channel, dev), p_remember: remember,
      });
      if (e) { console.error("check", e.message); return json({ ok: false, error: "server" }, 500); }
      return json(r);
    }

    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (err) {
    console.error("fatal", (err as Error).message);
    return json({ ok: false, error: "server" }, 500);
  }
});
