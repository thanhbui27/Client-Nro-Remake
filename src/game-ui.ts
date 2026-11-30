// Reassemble the original eight popup slices used by PopUp.paintPopUp.
// All pixels come from the existing PNGs; no replacement artwork is generated.
export async function initGameUI() {
  const load = async (name: string) => {
    const image = new Image(); image.src = `/game/ui/${name}.png`; await image.decode(); return image;
  };
  const popup = await load('myTexture2dimgPopup');
  const tile = popup.width;
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = tile * 3;
  const ctx = canvas.getContext('2d')!; ctx.imageSmoothingEnabled = false;
  const positions = [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]];
  positions.forEach(([x, y], index) => ctx.drawImage(popup, 0, index * tile, tile, tile, x * tile, y * tile, tile, tile));
  ctx.fillStyle = '#ffe5c7'; ctx.fillRect(tile, tile, tile, tile);
  document.documentElement.style.setProperty('--game-popup', `url("${canvas.toDataURL()}")`);
  document.documentElement.style.setProperty('--game-popup-slice', String(tile));
  // Original TField stores left/middle/right slices at 0/27/54 and 81/108/135.
  const field = await load('myTexture2dtf');
  const ratio = field.height / 162, width = 29 * ratio, height = 27 * ratio;
  for (const [name, start] of [['normal', 0], ['focus', 81]] as const) {
    canvas.width = width * 3; canvas.height = height;
    const fieldContext = canvas.getContext('2d')!;
    for (let index = 0; index < 3; index++) fieldContext.drawImage(field, 0, (start + index * 27) * ratio, width, height, index * width, 0, width, height);
    document.documentElement.style.setProperty(`--game-field-${name}`, `url("${canvas.toDataURL()}")`);
  }
  document.documentElement.style.setProperty('--game-field-slice', String(width));
  // Command.paintOngMau: a 10-unit cap at each end, with mid only between them.
  // A border image keeps the transparent corners clear instead of tiling under the caps.
  for (const [name, state] of [['normal', 0], ['focus', 1]] as const) {
    const pieces = await Promise.all(['left', 'mid', 'right'].map(side => load(`btn${state}${side}`)));
    const cap = pieces[0].width;
    canvas.width = cap * 3; canvas.height = pieces[0].height;
    const buttonContext = canvas.getContext('2d')!;
    pieces.forEach((piece, index) => buttonContext.drawImage(piece, index * cap, 0));
    document.documentElement.style.setProperty(`--game-button-${name}`, `url("${canvas.toDataURL()}")`);
    document.documentElement.style.setProperty('--game-button-slice', String(cap));
  }
  await Promise.all([document.fonts.load('16px NroRegular'), document.fonts.load('16px NroBold')]);
}
