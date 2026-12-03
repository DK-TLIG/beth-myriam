// POST /api/volunteer — "Become a Volunteer" form.
// Env: BREVO_API_KEY, MAIL_FROM, VOLUNTEER_TO (falls back to CONTACT_TO), TURNSTILE_SECRET_KEY
import { back, readForm, field, isEmail, turnstileOk, sendMail } from "../_lib/forms.js";
import { langOf } from "../_lib/lang.js";

export async function onRequestPost({ request, env }) {
  const form = await readForm(request);
  if (!form) return back(request, null, "error", "/become-a-volunteer/");
  if (field(form, "website")) return back(request, form, "sent"); // honeypot

  const location = field(form, "location", 200);
  const name = field(form, "name", 200);
  const email = field(form, "email", 254);
  const subject = field(form, "subject", 200);
  const message = field(form, "message", 10000);
  if (!name || !isEmail(email) || !subject || !message) return back(request, form, "invalid");
  if (!(await turnstileOk(form, request, env))) return back(request, form, "captcha");

  const ok = await sendMail(env, {
    to: env.VOLUNTEER_TO || env.CONTACT_TO || "",
    subject: `Beth Myriam volunteer: ${subject}`,
    replyTo: { email, name },
    rows: [
      ["Location", location || "-"],
      ["Name", name],
      ["Email", email],
      ["Subject", subject],
      ["How I can help", message],
      ["Language", langOf(form.get("lang"))],
    ],
  });
  return back(request, form, ok ? "sent" : "error");
}

export function onRequestGet({ request }) {
  return Response.redirect(new URL("/become-a-volunteer/", request.url).href, 303);
}
