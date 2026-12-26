/** `npm run setup`, `tailscale`, `pair`, `plugin`, `app:install`, `app:update` and `app:remove` all start here. Plain JavaScript, so an old Node.js can still say what is wrong. */
if (parseInt(process.versions.node) < 26) { console.error(`Node.js 26 or newer is needed: https://nodejs.org. This is ${process.version}.`); process.exit(1); }
await import(`./${process.argv[2]}.ts`);
