// The raccoon. Original artwork, drawn here as vectors.
(function (root) {
  'use strict';
  const INK = '#262c38';
  const FUR = '#a3aab8';
  const DARK = '#5a657a';
  const CREAM = '#fbf6ec';
  const BLUSH = '#f0aaa2';
  const CAP = '#338ced';
  const line = `stroke="${INK}" stroke-width="4.500" stroke-linejoin="round" stroke-linecap="round"`;
  const each = (a, b, f) => [a, b].map(f).join('');

  // A fat line drawn three times: outline, fur, stripes.
  const tail = (d, w, stripes) => `
    <g fill="none" stroke-linecap="round">
      <path d="${d}" stroke="${INK}" stroke-width="${w + 9}"/>
      <path d="${d}" stroke="${FUR}" stroke-width="${w}"/>
      <path d="${d}" stroke="${DARK}" stroke-width="${w}" stroke-linecap="butt" pathLength="${stripes * 4}" stroke-dasharray="2 2" stroke-dashoffset="-1"/>
    </g>`;

  const ears = (l, r, y) => each([l, -1], [r, 1], ([x, side]) => `
    <circle cx="${x}" cy="${y}" r="15" fill="${DARK}" ${line}/><circle cx="${x + side}" cy="${y + 1}" r="8" fill="${CREAM}"/>`);

  const EYES = {
    open: each(63, 117, (x) => `
      <ellipse cx="${x}" cy="72" rx="9.500" ry="10.500" fill="${INK}"/><circle cx="${x + 3}" cy="67.500" r="3.800" fill="#fff"/><circle cx="${x - 3.5}" cy="76.500" r="1.900" fill="#fff"/>`),
    half: each(63, 117, (x) => `
      <path d="M${x - 9.5} 71H${x + 9.5}Q${x + 9} 82 ${x} 82Q${x - 9} 82 ${x - 9.5} 71Z" fill="${INK}"/><circle cx="${x + 3.5}" cy="75" r="2.200" fill="#fff"/>
      <path d="M${x - 11} 71H${x + 11}" stroke="${CREAM}" stroke-width="2.600" stroke-linecap="round"/>`),
    closed: each(63, 117, (x) => `
      <path d="M${x - 9} 71Q${x} 81 ${x + 9} 71" fill="none" stroke="${CREAM}" stroke-width="3.400" stroke-linecap="round"/>`),
  };
  const MOUTH = {
    smile: `<path d="M83 86Q86.500 90.500 90 86.500Q93.500 90.500 97 86" fill="none" stroke="${INK}" stroke-width="2.500" stroke-linecap="round"/>`,
    yawn: `<ellipse cx="90" cy="89.500" rx="4.200" ry="4.800" fill="${INK}"/><ellipse cx="90" cy="92" rx="2.400" ry="1.800" fill="${BLUSH}"/>`,
    calm: `<path d="M86.500 87Q90 89.500 93.500 87" fill="none" stroke="${INK}" stroke-width="2.500" stroke-linecap="round"/>`,
  };

  // Face centred on x = 90, kept low on the body for a baby look.
  const face = (eyes, mouth) => `
    ${each([63, -12], [117, 12], ([x, t]) => `<ellipse cx="${x}" cy="68" rx="29" ry="22" transform="rotate(${t} ${x} 68)" fill="${CREAM}"/>`)}
    ${each([61, -14], [119, 14], ([x, t]) => `<ellipse cx="${x}" cy="73" rx="25" ry="17" transform="rotate(${t} ${x} 73)" fill="${DARK}"/>`)}
    <ellipse cx="90" cy="85" rx="17" ry="12.500" fill="${CREAM}"/>
    ${each(43, 137, (x) => `<ellipse cx="${x}" cy="94" rx="7" ry="4.200" fill="${BLUSH}"/>`)}
    ${EYES[eyes]}
    <ellipse cx="90" cy="79" rx="5" ry="3.600" fill="${INK}"/>
    ${MOUTH[mouth]}`;

  const blob = `<path d="M90 14C131 14 154 40 158 74C160 94 169 106 164 127C159 147 134 149 90 149C46 149 21 147 16 127C11 106 20 94 22 74C26 40 49 14 90 14Z" fill="${FUR}" ${line}/>`;
  const forehead = `<path d="M90 18Q99 32 90 47Q81 32 90 18Z" fill="${DARK}"/>`;
  const paw = (x, y, t) => `<ellipse cx="${x}" cy="${y}" rx="9" ry="7" transform="rotate(${t} ${x} ${y})" fill="${DARK}" ${line}/>`;

  const sitting = (eyes, mouth, wave) => ({
    box: '-1 4 200 156',
    art: `
      ${tail('M150 132C172 136 180 120 172 104', 25, 2)}
      ${ears(41, 139, 30)}
      ${wave ? paw(13, 86, 50) : ''}
      ${blob}
      <ellipse cx="90" cy="127" rx="37" ry="18" fill="${CREAM}"/>
      ${forehead}
      ${face(eyes, mouth)}
      ${wave ? '' : paw(66, 117, 14)}${paw(114, 117, -14)}
      ${each(64, 116, (x) => `<ellipse cx="${x}" cy="149" rx="14" ry="7" fill="${DARK}" ${line}/>`)}`,
  });

  const melted = {
    box: '4 -22 218 140',
    art: `
      ${tail('M178 98C200 102 208 88 199 76', 22, 2)}
      <g class="breathe">
        ${ears(40, 160, 36)}
        <path d="M100 18C146 18 184 48 191 84C195 108 178 112 100 112C22 112 5 108 9 84C16 48 54 18 100 18Z" fill="${FUR}" ${line}/>
        <g transform="translate(10 7)">${face('closed', 'calm')}</g>
        <path d="M74 20C80 -8 118 -20 146 2C134 2 127 9 127 20Z" fill="${CAP}" ${line}/>
        <circle cx="148" cy="5" r="7.500" fill="${CREAM}" ${line}/>
        <rect x="68" y="14" width="64" height="13" rx="6.500" fill="${CREAM}" ${line}/>
      </g>
      ${each(76, 124, (x) => `<ellipse cx="${x}" cy="111" rx="10" ry="5.500" fill="${DARK}" ${line}/>`)}
      <g class="zz" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M182 8H193L182 20H193"/><path d="M203 -14H211L203 -5H211"/></g>`,
  };

  const MOODS = {
    good: sitting('open', 'smile', true),
    warn: sitting('half', 'yawn', false),
    bad: melted,
  };

  root.Mascot = {
    // Decorative: the words next to it always say the same thing.
    draw(mood) {
      const { box, art } = MOODS[mood] || melted;
      const holder = document.createElement('div');
      holder.innerHTML = `<svg class="mascot" xmlns="http://www.w3.org/2000/svg" viewBox="${box}" aria-hidden="true">${art}</svg>`;
      return holder.firstChild;
    },
    icon: () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 -14 164 164" width="100%" height="100%"><rect x="8" y="-14" width="164" height="164" fill="#9dc8f7"/>${ears(41, 139, 30)}${blob}${forehead}${face('closed', 'calm')}</svg>`,
  };
})(window);
