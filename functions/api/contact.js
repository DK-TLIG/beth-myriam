// POST /api/contact — contact form (Contact and Mission pages).
// Env: BREVO_API_KEY, MAIL_FROM, CONTACT_TO, TURNSTILE_SECRET_KEY
import { back, readForm, field, isEmail, turnstileOk, sendMail } from "../_lib/forms.js";
import { langOf } from "../_lib/lang.js";

export async function onRequestPost({ request, env }) {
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

export function onRequestGet({ request }) {
  return Response.redirect(new URL("/contact/", request.url).href, 303);
}
