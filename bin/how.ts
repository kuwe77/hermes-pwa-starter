/** What to do on the phone, in the words the installer and `npm run pair` print. Your Hermes sends them on to you. */
export function how(origin: string, login: string, code = ''): string {
  const act = code ? 'type the code' : 'tap Sign in with Tailscale';
  return `
  App    ${origin}
${code ? `  Code   ${code.slice(0, 4)}-${code.slice(4)}   (works once, for 10 minutes)\n` : ''}
  First put Tailscale on that device: https://tailscale.com/download
    Sign in there${login ? ` as ${login}, the account this computer uses` : ' with the same account as on this computer'}, and leave it on.
  On a phone, copy the address and paste it in Safari or Chrome. A tap in Telegram may open it inside Telegram.
  iPhone or iPad: open the address in Safari, then Share > Add to Home Screen.
    Open Hermes from the Home Screen and ${act} there.
    Signing in inside Safari counts for Safari only, not for the Home Screen app.
  Android: open the address in Chrome and ${act}. Then open Chrome's menu and tap Add to Home screen or Install.
  A computer: open the address in the browser and ${act}.
${code && login ? '\n  A device on that Tailscale account needs no code: tap Sign in with Tailscale instead.\n' : ''}`;
}
