// GameCanvas.loadBG/getYBackground/paintBGGameScr. Coordinates are logical x2 pixels.
const sky = [1618168, 1938102, 43488, 16316528, 1628316, 3270903, 3576979, 6999725, 14594155, 8562616, 16026508, 1052688, 13952747, 15268088, 1628316, 2631752, 4079166];
export const skyColor = (type: number) => `#${(sky[type] ?? sky[16]).toString(16).padStart(6, '0')}`;
const vertical = [[2,3,4,6], [1,2,3,6], [1,2,5,8,10], [0,0,2], [1,2,3,7], [4,6,10,15], [2,3,4,7,10], [3,4,5,6], [1,2,4,8], [2,3,5,8], [0,2], [2,3,6], [2,3,4], [5], [2,3,4,6], [2,3], [2,3,4,6]];
export function backgroundLayout(type: number, height: number, h: number[], mapId = -1) {
  const g = Math.trunc(height * 2 / 3), y: number[] = [];
  switch (type) {
    case 0: y[0]=g-h[0]+70; y[1]=y[0]-h[1]+20; y[2]=y[1]-h[2]+30; y[3]=y[2]-h[3]+50; break;
    case 1: y[0]=g-h[0]+120; y[1]=y[0]-h[1]+40; y[2]=y[1]-90; y[3]=y[2]-25; break;
    case 2: y[0]=g-h[0]+150; y[1]=y[0]-h[1]-60; y[2]=y[1]-h[2]-40; y[3]=y[2]-h[3]-10; y[4]=y[3]-h[4]; break;
    case 3: y[0]=g-h[0]+10; y[1]=y[0]+80; y[2]=y[1]-h[2]-10; break;
    case 4: y[0]=g-h[0]+130; y[1]=y[0]-h[1]; y[2]=y[1]-h[2]-20; y[3]=y[1]-h[2]-80; break;
    case 5: y[0]=g-h[0]+40; y[1]=y[0]-h[1]+10; y[2]=y[1]-h[2]+15; y[3]=y[2]-h[3]+50; break;
    case 6: y[0]=g-h[0]+100; y[1]=y[0]-h[1]-30; y[2]=y[1]-h[2]+10; y[3]=y[2]-h[3]+15; y[4]=y[3]-h[4]+15; break;
    case 7: y[0]=g-h[0]+20; y[1]=y[0]-h[1]+15; y[2]=y[1]-h[2]+20; y[3]=y[1]-h[2]-10; break;
    case 8: y[0]=g+47-(mapId===103?100:0); y[1]=y[0]-h[1]-10; y[2]=y[1]-h[2]+40; y[3]=y[2]-h[3]+10; break;
    case 9: y[0]=g-h[0]+100; y[1]=y[0]-h[1]+22; y[2]=y[1]-h[2]+50; y[3]=y[2]-h[3]; break;
    case 10: y[0]=g-h[0]-45; y[1]=y[0]-h[1]-10; break;
    case 11: y[0]=g-h[0]+60; y[1]=y[0]-h[1]+5; y[2]=y[1]-h[2]-15; break;
    case 12: y.push(g+40,g,g-40); break;
    case 13: y.push(g-80); break;
    case 15: y.push(g-20,g-100); break;
    default: y[0]=g-h[0]+75; y[1]=y[0]-h[1]+50; y[2]=y[1]-h[2]+50; y[3]=y[2]-h[3]+90;
  }
  return y;
}
export function backgroundLayers(type: number) { return vertical[type] ?? vertical[16]; }
export function backgroundPosition(type: number, layer: number, baseY: number, cameraX: number, cameraY: number, viewportHeight: number, width: number, tick: number) {
  const xShifts = type===0||type>=14 ? [1,3,5,7] : [1,2,3,7,8];
  if (type===11) xShifts[2]=0;
  const drift = (type===2&&layer===2||type===6&&layer===0||type===12&&layer===0) ? tick*2 : (type===4&&layer===1||type===12&&layer===1) ? tick : 0;
  const shift = backgroundLayers(type)[layer], xShift=xShifts[layer];
  const translate = type===3 ? -(cameraY-(325-Math.trunc(viewportHeight*2/3))) : type===10 ? -(cameraY-(380-Math.trunc(viewportHeight*2/3))) : 0;
  return { x: xShift ? -(((Math.trunc(cameraX)+drift)>>xShift)%width) : 0, y: baseY-(shift>0 ? Math.min(Math.trunc(cameraY),Math.trunc(viewportHeight))>>shift : 0)+translate };
}
export function fillBackgroundBottom(type: number, layer: number) {
  const layers: Record<number, number[]> = {1:[0],2:[0,1,2,4],3:[0,2],4:[0,1,2],5:[],6:[0,1,3,4],7:[0,3],9:[0,3],10:[1]};
  return !layers[type] || layers[type].includes(layer);
}
