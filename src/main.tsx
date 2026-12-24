import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';
import { restore } from './lib/store.ts';
const root = createRoot(document.getElementById('root')!); const topic = /^\/t\/([^/]+)/.exec(location.pathname)?.[1];
// A few milliseconds to pick up what this phone kept, so the first thing drawn is the chat and not an empty page.
void Promise.race([restore(topic ? decodeURIComponent(topic) : null).catch(() => {}), new Promise((r) => setTimeout(r, 300))]).then(() => root.render(<App />));
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
