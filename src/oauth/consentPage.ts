import { createHash } from 'node:crypto';
import { SCOPE_DESCRIPTIONS, type Scope } from './scopes.js';

const STYLE = `
:root {
  color-scheme: light dark;
  --bg: #fafafa; --card: #ffffff; --raised: #f4f4f5;
  --text: #171717; --text-2: #525252; --muted: #737373;
  --line: rgba(23, 23, 23, 0.08); --line-strong: rgba(23, 23, 23, 0.16);
  --primary: #171717; --on-primary: #ffffff;
  --focus: #2f5bd3; --warn-bg: #fdf6e7; --warn-text: #7a4b00; --error: #b42318;
  --font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #141415; --card: #19191b; --raised: #232325;
    --text: #ededed; --text-2: #a1a1a6; --muted: #85858b;
    --line: rgba(237, 237, 237, 0.08); --line-strong: rgba(237, 237, 237, 0.16);
    --primary: #ededed; --on-primary: #141415;
    --focus: #7c9cf0; --warn-bg: #2a2416; --warn-text: #e8c47a; --error: #f2817a;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0; min-height: 100vh; display: grid; place-items: start center; padding: 64px 16px;
  background: var(--bg); color: var(--text); font: 400 15px/1.5 var(--font);
}
main { width: 100%; max-width: 440px; background: var(--card); border: 1px solid var(--line); border-radius: 16px; padding: 32px; }
.product { margin: 0 0 24px; font-size: 13px; font-weight: 500; color: var(--text-2); }
h1 { margin: 0 0 8px; font-size: 20px; line-height: 1.35; font-weight: 500; }
p { margin: 0; color: var(--text-2); }
.note { font-size: 13px; color: var(--muted); }
.destination { margin-top: 20px; padding: 12px 16px; border-radius: 8px; background: var(--raised); }
.destination strong { display: block; margin-top: 2px; font: 500 15px/1.4 var(--mono); color: var(--text); overflow-wrap: anywhere; }
.warning { margin-top: 12px; padding: 12px 16px; border-radius: 8px; background: var(--warn-bg); color: var(--warn-text); font-size: 13px; }
h2 { margin: 24px 0 8px; font-size: 13px; font-weight: 500; color: var(--text-2); }
ul { margin: 0; padding: 0; list-style: none; border-top: 1px solid var(--line); }
li { padding: 12px 0; border-bottom: 1px solid var(--line); }
li code { display: block; font: 500 13px/1.4 var(--mono); color: var(--text); }
li span { font-size: 13px; color: var(--text-2); }
form { margin-top: 24px; display: grid; gap: 16px; }
label { display: grid; gap: 4px; font-size: 13px; font-weight: 500; }
input {
  height: 40px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--line-strong);
  background: var(--card); color: var(--text); font: inherit;
}
.error { padding: 12px 16px; border-radius: 8px; border: 1px solid var(--error); color: var(--error); font-size: 13px; }
.actions { display: flex; gap: 12px; margin-top: 8px; }
button {
  flex: 1; height: 40px; border-radius: 8px; font: 500 15px/1 var(--font); cursor: pointer;
  border: 1px solid var(--line-strong); background: var(--raised); color: var(--text);
  transition: background-color 120ms ease-out, border-color 120ms ease-out;
}
button.primary { background: var(--primary); border-color: var(--primary); color: var(--on-primary); }
button:hover { border-color: var(--text-2); }
input:focus-visible, button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
`;

const STYLE_HASH = createHash('sha256').update(STYLE).digest('base64');

/** Security policy for these pages that only lets the form post here or to the client. */
export function pageCsp(formActionOrigin?: string): string {
  const formAction = formActionOrigin ? `'self' ${formActionOrigin}` : `'none'`;
  return [
    `default-src 'none'`,
    `style-src 'sha256-${STYLE_HASH}'`,
    `form-action ${formAction}`,
    `frame-ancestors 'none'`,
    `base-uri 'none'`,
  ].join('; ');
}

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch,
  );

const layout = (title: string, body: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
<p class="product">Acctelligence</p>
${body}
</main>
</body>
</html>`;

export interface ConsentPageParams {
  requestId: string;
  clientName: string | null;
  redirectUri: string;
  loopback: boolean;
  scopes: readonly Scope[];
  email?: string;
  error?: string;
}

export function renderConsentPage(p: ConsentPageParams): string {
  const host = new URL(p.redirectUri).host;
  const client = p.clientName ? escapeHtml(p.clientName) : 'An unnamed app';
  const scopes = p.scopes
    .map((scope) => `<li><code>${scope}</code><span>${escapeHtml(SCOPE_DESCRIPTIONS[scope])}</span></li>`)
    .join('\n');

  return layout(
    'Authorize access',
    `<h1>${client} wants to access your account</h1>
<p class="note">The app name is provided by the app itself and has not been verified.</p>
<div class="destination">
<p class="note">After you decide, you will be sent to</p>
<strong>${escapeHtml(host)}</strong>
</div>
${
  p.loopback
    ? `<p class="warning">This address is on your own computer. Continue only if you started this sign-in from an app you trust.</p>`
    : ''
}
<h2>It will be able to</h2>
<ul>
${scopes}
</ul>
<form method="post" action="authorize">
<input type="hidden" name="request_id" value="${escapeHtml(p.requestId)}">
${p.error ? `<p class="error" role="alert">${escapeHtml(p.error)}</p>` : ''}
<label>Email
<input type="email" name="email" autocomplete="username" value="${escapeHtml(p.email ?? '')}" required>
</label>
<label>Password
<input type="password" name="password" autocomplete="current-password" required>
</label>
<div class="actions">
<button class="primary" type="submit" name="decision" value="approve">Allow access</button>
<button type="submit" name="decision" value="deny" formnovalidate>Deny</button>
</div>
</form>`,
  );
}

export function renderErrorPage(title: string, message: string): string {
  return layout(title, `<h1>${escapeHtml(title)}</h1>\n<p>${escapeHtml(message)}</p>`);
}
