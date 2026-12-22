// POST /api/contact — contact form (Contact and Mission pages).
// Env: BREVO_API_KEY, MAIL_FROM, CONTACT_TO, TURNSTILE_SECRET_KEY
// Optional: HEARTBEAT_TOKEN + HEARTBEAT_TO turn on the mail heartbeat (see below).
import { back, readForm, field, isEmail, turnstileOk, sendMail } from "../_lib/forms.js";
import { langOf } from "../_lib/lang.js";

export async function onRequestPost({ request, env }) {
  const beat = await heartbeat(request, env);
  if (beat) return beat;

  const form = await readForm(request);
  if (!form) return back(request, null, "error", "/contact/");
  if (field(form, "website")) return back(request, form, "sent"); // honeypot: pretend success

  const name = field(form, "name", 200);
  const email = field(form, "email", 254);
  const subject = field(form, "subject", 200);
  const message = field(form, "message", 10000);
  if (!name || !isEmail(email) || !message) return back(request, form, "invalid");
  if (!(await turnstileOk(form, request, env))) return back(request, form, "captcha");

  const ok = await sendMail(env, {
    to: env.CONTACT_TO || "",
    subject: `Beth Myriam: ${subject || "Contact form"}`,
    replyTo: { email, name },
    rows: [
      ["Name", name],
      ["Email", email],
      ["Subject", subject || "-"],
      ["Message", message],
      ["Language", langOf(form.get("lang"))],
      ["Sent from", field(form, "return", 300) || "/contact/"],
    ],
  });
  return back(request, form, ok ? "sent" : "error");
}

// Mail heartbeat: a monitor posts here twice a day with the X-Heartbeat-Token
// header. The function then sends a test mail through the same Brevo path as a
// real contact message, but to HEARTBEAT_TO (never CONTACT_TO), and answers with
// JSON. The monitor checks that the mail arrives. If HEARTBEAT_TOKEN or
// HEARTBEAT_TO is not set, the check is off and the request is handled as an
// ordinary form post. Returns null when the request is not a heartbeat.
async function heartbeat(request, env) {
  const given = request.headers.get("X-Heartbeat-Token");
  if (given === null || !env.HEARTBEAT_TOKEN || !env.HEARTBEAT_TO) return null;
  if (!(await sameSecret(given, env.HEARTBEAT_TOKEN))) {
    return Response.json({ ok: false, error: "forbidden" }, { status: 403 });
  }
  const now = new Date().toISOString();
  const ok = await sendMail(env, {
    to: env.HEARTBEAT_TO,
    subject: `Beth Myriam heartbeat ${now}`,
    rows: [
      ["Heartbeat", "Automatic test of the contact form mail. No reply needed."],
      ["Time", now],
    ],
  });
  return Response.json({ ok }, { status: ok ? 200 : 502 });
}

// Constant-time comparison: hash both so the lengths match.
async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  return crypto.subtle.timingSafeEqual(ha, hb);
}

export function onRequestGet({ request }) {
  return Response.redirect(new URL("/contact/", request.url).href, 303);
}
