/* Icone di Kosmora: glifi geometrici originali, tratto sottile, colore = currentColor. */
(function () {
  "use strict";
  const svg = (body) =>
    `<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

  window.KosmoraIcons = {
    // Archivio: cubo di dati aperto
    archivio: svg(`<path d="M24 6 40 15v18L24 42 8 33V15z"/><path d="M8 15l16 9 16-9M24 24v18"/><circle cx="24" cy="15" r="2.2" fill="currentColor"/>`),
    // Note: foglio con onda di scrittura
    note: svg(`<rect x="11" y="7" width="26" height="34" rx="4"/><path d="M17 17h14M17 24c3-3 5 3 8 0s5 3 6 0M17 31h9"/>`),
    // Sistema: anelli concentrici con nodo
    sistema: svg(`<circle cx="24" cy="24" r="16"/><circle cx="24" cy="24" r="8" stroke-dasharray="3 4"/><circle cx="24" cy="24" r="2.5" fill="currentColor"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6"/>`),
    // Orizzonte (browser): pianeta con orizzonte e traiettoria
    orizzonte: svg(`<circle cx="24" cy="24" r="15"/><path d="M9 27c9-4 21-4 30 0"/><ellipse cx="24" cy="24" rx="22" ry="7" transform="rotate(-18 24 24)" stroke-dasharray="2 4"/>`),
    // Posta (agente): busta con una scintilla, il segno degli agenti
    posta: svg(`<rect x="6" y="12" width="30" height="24" rx="4"/><path d="M6 15l15 11 15-11"/><path d="M40 6v8M36 10h8" stroke-width="2.2"/>`),
    agente: svg(`<circle cx="24" cy="24" r="7"/><path d="M24 5v6M24 37v6M5 24h6M37 24h6M10.6 10.6l4.2 4.2M33.2 33.2l4.2 4.2M10.6 37.4l4.2-4.2M33.2 14.8l4.2-4.2"/>`),
    check: svg(`<path d="M10 25l9 9 19-20"/>`),
    gear: svg(`<circle cx="24" cy="24" r="6"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M11.3 36.7l3.5-3.5M33.2 14.8l3.5-3.5"/>`),
    // Installa
    installa: svg(`<path d="M24 8v22M15 21l9 9 9-9"/><path d="M9 34v4a3 3 0 0 0 3 3h24a3 3 0 0 0 3-3v-4"/>`),
    costellazione: svg(`<circle cx="12" cy="14" r="2.5" fill="currentColor"/><circle cx="34" cy="10" r="2" fill="currentColor"/><circle cx="26" cy="28" r="3" fill="currentColor"/><circle cx="38" cy="36" r="2" fill="currentColor"/><circle cx="10" cy="36" r="2" fill="currentColor"/><path d="M12 14l14 14 8-18M26 28l12 8M26 28 10 36" stroke-width="1.2" opacity=".7"/>`),
    power: svg(`<path d="M24 8v14"/><path d="M14 13a14 14 0 1 0 20 0"/>`),
    close: svg(`<path d="M15 15l18 18M33 15 15 33"/>`),
    orbit: svg(`<circle cx="24" cy="24" r="5"/><ellipse cx="24" cy="24" rx="18" ry="8"/>`),
    solo: svg(`<rect x="9" y="9" width="30" height="30" rx="5"/>`),
    split: svg(`<rect x="7" y="10" width="15" height="28" rx="3"/><rect x="26" y="10" width="15" height="28" rx="3"/>`),
    plus: svg(`<path d="M24 12v24M12 24h24"/>`),
    wifi: svg(`<path d="M8 20a23 23 0 0 1 32 0M14 26a14 14 0 0 1 20 0M20 32a6 6 0 0 1 8 0"/><circle cx="24" cy="37" r="1.6" fill="currentColor"/>`),
    volume: svg(`<path d="M10 19h7l9-7v24l-9-7h-7z"/><path d="M32 18a8 8 0 0 1 0 12M36 13a15 15 0 0 1 0 22"/>`),
    battery: svg(`<rect x="6" y="16" width="32" height="16" rx="3"/><path d="M42 21v6"/>`),
    mic: svg(`<rect x="18" y="7" width="12" height="22" rx="6"/><path d="M11 23a13 13 0 0 0 26 0M24 36v6"/>`),
    folder: svg(`<path d="M6 14a3 3 0 0 1 3-3h9l4 4h17a3 3 0 0 1 3 3v17a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z"/>`),
    file: svg(`<path d="M13 6h15l9 9v24a3 3 0 0 1-3 3H13a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3z"/><path d="M28 6v9h9"/>`),
    image: svg(`<rect x="7" y="9" width="34" height="30" rx="4"/><circle cx="17" cy="19" r="3"/><path d="M7 33l10-9 8 7 6-5 10 8"/>`),
    music: svg(`<path d="M19 34V12l18-4v22"/><circle cx="14" cy="34" r="5"/><circle cx="32" cy="30" r="5"/>`),
    download: svg(`<path d="M24 8v22M15 21l9 9 9-9M10 40h28"/>`),
    home: svg(`<path d="M8 22 24 9l16 13v16a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2z"/><path d="M19 40V28h10v12"/>`),
    trash: svg(`<path d="M9 13h30M19 13V8h10v5M13 13l2 27h18l2-27"/>`),
    back: svg(`<path d="M29 10 15 24l14 14"/>`),
    forward: svg(`<path d="M19 10l14 14-14 14"/>`),
    reload: svg(`<path d="M38 24a14 14 0 1 1-4-9.9"/><path d="M38 8v8h-8"/>`),
    search: svg(`<circle cx="21" cy="21" r="12"/><path d="M30 30l10 10"/>`),
    edit: svg(`<path d="M30 9l9 9-20 20H10v-9z"/>`),
  };
})();
