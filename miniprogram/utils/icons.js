function toSvgDataUri(svg) {
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg.trim());
}

function wrapStrokeSvg(inner, color = "#D97757") {
  return toSvgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`
  );
}

const ICONS = {
  bottle: wrapStrokeSvg(
    '<path d="M9 3h6"/><path d="M10 3v3l-2 2.5V19a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2V8.5L14 6V3"/><path d="M8 12h8"/><path d="M8 16h5"/>',
    "#D97757"
  ),
  breast: wrapStrokeSvg(
    '<path d="M12 20.5s-7-4.35-7-9.8A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7 3.1c0 5.45-7 9.8-7 9.8z"/>',
    "#D97757"
  ),
  bowl: wrapStrokeSvg(
    '<path d="M4 12h16a8 8 0 0 1-16 0z"/><path d="M9 19h6"/><path d="M15 5l3-2"/>',
    "#C88A3B"
  ),
  moon: wrapStrokeSvg(
    '<path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"/>',
    "#5B8A72"
  ),
  droplet: wrapStrokeSvg(
    '<path d="M12 3l5.5 6.8a7 7 0 1 1-11 0L12 3z"/>',
    "#C88A3B"
  ),
  bath: wrapStrokeSvg(
    '<path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-3z"/><path d="M7 12V7a2 2 0 0 1 4 0"/><circle cx="15" cy="7" r="1.2"/><circle cx="18" cy="5" r="1"/>',
    "#C88A3B"
  ),
  vaccine: wrapStrokeSvg(
    '<path d="M18 3l3 3"/><path d="M16 5l3 3"/><path d="M7 14l9-9 3 3-9 9H7v-3z"/><path d="M4 20l3-3"/><path d="M11 10l3 3"/>',
    "#5B8A72"
  ),
  shield: wrapStrokeSvg(
    '<path d="M12 3l7 3v6c0 4.8-3 8.2-7 9.5C8 20.2 5 16.8 5 12V6l7-3z"/><path d="M9.5 12.2l1.8 1.8 3.5-3.6"/>',
    "#5B8A72"
  ),
  shieldMuted: wrapStrokeSvg(
    '<path d="M12 3l7 3v6c0 4.8-3 8.2-7 9.5C8 20.2 5 16.8 5 12V6l7-3z"/><path d="M12 9v6"/><path d="M9 12h6"/>',
    "#8F6B58"
  ),
  ruler: wrapStrokeSvg(
    '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 7v4"/><path d="M11 7v6"/><path d="M15 7v4"/><path d="M19 7v3"/>',
    "#5B8A72"
  ),
  camera: wrapStrokeSvg(
    '<path d="M4 8h3l2-2h6l2 2h3a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z"/><circle cx="12" cy="13.5" r="3.2"/>',
    "#D97757"
  ),
  sparkle: wrapStrokeSvg(
    '<path d="M12 3l2.2 5.3L19.5 10.5l-5.3 2.2L12 18l-2.2-5.3L4.5 10.5l5.3-2.2L12 3z"/>',
    "#C88A3B"
  ),
  users: wrapStrokeSvg(
    '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="16.5" cy="9" r="2.5"/><path d="M15.5 19a4.5 4.5 0 0 1 5-4.4"/>',
    "#5B8A72"
  ),
  plus: wrapStrokeSvg('<path d="M12 5v14"/><path d="M5 12h14"/>', "#FFFDF9"),
  plusWarm: wrapStrokeSvg('<path d="M12 5v14"/><path d="M5 12h14"/>', "#D97757"),
  trash: wrapStrokeSvg(
    '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M7 7l1 12a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2l1-12"/>',
    "#9E9085"
  ),
  check: wrapStrokeSvg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', "#5B8A72"),
  chevronLeft: wrapStrokeSvg('<path d="M15 18l-6-6 6-6"/>', "#75685E"),
  chevronRight: wrapStrokeSvg('<path d="M9 18l6-6-6-6"/>', "#75685E"),
  share: wrapStrokeSvg(
    '<path d="M4 12v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6"/><polyline points="16 6 12 2 8 6"/><line x1="12" y1="2" x2="12" y2="15"/>',
    "#D97757"
  ),
  refresh: wrapStrokeSvg(
    '<path d="M20 11a8 8 0 1 0 2 5.3"/><polyline points="20 4 20 11 13 11"/>',
    "#75685E"
  ),
  babyAvatar: toSvgDataUri(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><circle cx="40" cy="40" r="38" fill="#F9EBE4" stroke="#E8D2C5" stroke-width="2"/><path d="M35 18c4-3 10-1 10 4 0 3-3 5-5 5" fill="none" stroke="#D97757" stroke-width="3" stroke-linecap="round"/><circle cx="40" cy="44" r="20" fill="#FFFDF9" stroke="#D97757" stroke-width="2.5"/><circle cx="33" cy="42" r="2.2" fill="#2C2520"/><circle cx="47" cy="42" r="2.2" fill="#2C2520"/><path d="M35 50c2.5 2.8 7.5 2.8 10 0" fill="none" stroke="#D97757" stroke-width="2.5" stroke-linecap="round"/><circle cx="28" cy="47" r="3" fill="#F4C7B5"/><circle cx="52" cy="47" r="3" fill="#F4C7B5"/></svg>'
  ),
};

module.exports = {
  ICONS,
};
