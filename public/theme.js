// Runs before first paint so a chosen theme or design never flashes the other one.
try { const d = document.documentElement.dataset, t = localStorage.getItem('theme'); if (t === 'light' || t === 'dark') d.theme = t; d.design = localStorage.getItem('design') || 'glass'; } catch {}
