// The default target: a tin can drawn in SVG. One source for the booth (inline SVG) and the result card
// (the same drawing as a data URL, so the card canvas can be exported even from file://).
(function (root) {
  const TAN = (root.TAN = root.TAN || {});

  // Target space: x across, y up from the plank (0) to the top of the can (-150). Same box as the hit box.
  const CAN_MARKUP = [
    '<defs>',
    '<linearGradient id="can-metal" x1="-47" y1="0" x2="47" y2="0" gradientUnits="userSpaceOnUse">',
    '<stop offset="0" stop-color="#59636b"/><stop offset="0.28" stop-color="#e9eef1"/>',
    '<stop offset="0.55" stop-color="#a3adb5"/><stop offset="1" stop-color="#4b545b"/></linearGradient>',
    '<linearGradient id="can-label" x1="-47" y1="0" x2="47" y2="0" gradientUnits="userSpaceOnUse">',
    '<stop offset="0" stop-color="#0f5c4a"/><stop offset="0.3" stop-color="#22a184"/>',
    '<stop offset="0.6" stop-color="#1a8a70"/><stop offset="1" stop-color="#0b4a3b"/></linearGradient>',
    '</defs>',
    '<ellipse cx="0" cy="-3" rx="46" ry="7" fill="#3b4247"/>',
    '<rect x="-46" y="-146" width="92" height="143" fill="url(#can-metal)"/>',
    '<rect x="-46" y="-124" width="92" height="96" fill="url(#can-label)"/>',
    '<path d="M-46 -124 Q0 -116 46 -124 M-46 -28 Q0 -20 46 -28" fill="none" stroke="#f1c40f" stroke-width="3"/>',
    '<path d="M0 -104 l6 13 l14 1 l-11 9 l4 14 l-13 -8 l-13 8 l4 -14 l-11 -9 l14 -1 Z" fill="#f1c40f" stroke="#7a5a00" stroke-width="1.2"/>',
    '<text x="0" y="-44" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-size="21" font-weight="900" fill="#fff8e1" stroke="#0b4a3b" stroke-width="0.8">LATA</text>',
    '<rect x="-34" y="-146" width="9" height="143" fill="#ffffff" opacity="0.28"/>',
    '<ellipse cx="0" cy="-146" rx="46" ry="9" fill="#cdd5db" stroke="#59636b" stroke-width="2"/>',
    '<ellipse cx="0" cy="-146" rx="37" ry="6" fill="#aab4bc"/>',
    '<path d="M-6 -150 q6 -5 14 0 q-2 7 -14 4 Z" fill="#8d979f" stroke="#59636b" stroke-width="1.2"/>',
  ].join('');
  TAN.CAN_MARKUP = CAN_MARKUP;

  // Same drawing as a standalone SVG (viewBox fits the can; 1 unit = 1 px at 120x170).
  TAN.DEFAULT_FACE = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-60 -162 120 170" width="240" height="340">' + CAN_MARKUP + '</svg>');
  TAN.DEFAULT_FACE_BOX = { x: -60, y: -162, w: 120, h: 170 };

  // The sign: "TIRO ÀS LATAS" by default, "TIRO AO ZE" with ?name=ZE.
  TAN.DEFAULT_NAME = 'LATAS';
  TAN.signTitle = name => (!name || name === TAN.DEFAULT_NAME) ? 'TIRO ÀS LATAS' : `TIRO AO ${name}`;
})(typeof window !== 'undefined' ? window : globalThis);
