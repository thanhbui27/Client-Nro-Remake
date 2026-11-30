import type { Catalog, Player, TileMap, Waypoint } from './model.ts';

// The Unity project updates Char in FixedUpdate at 0.02 seconds (TimeManager.asset).
export const STEP = 0.02;
export type Motion = { state: 1|2|3|4|10; vx: number; vy: number; ticks: number; hover: number; pose: number };
export const newMotion = (): Motion => ({ state: 1, vx: 0, vy: 0, ticks: 0, hover: 0, pose: 0 });
export function tileFlags(map: TileMap, flags: Catalog['collision'][number], x: number, y: number) {
  const col=Math.floor(x/24), row=Math.floor(y/24);
  return col<0||col>=map.width||row<0||row>=map.height ? 0 : flags[map.tiles[row*map.width+col]]??0;
}
export function inWaypoint(p: {x:number;y:number}, waypoint: Waypoint) {
  const [x1,y1,x2,y2]=waypoint.bounds;
  return p.x>=x1&&p.x<=x2&&p.y>=y1&&p.y<=y2;
}
export function stepMovement(p: Player, m: Motion, map: TileMap, flags: Catalog['collision'][number], horizontal: number, up: boolean, down: boolean) {
  const at=(x:number,y:number)=>tileFlags(map,flags,x,y), grounded=()=>!!(at(p.x,p.y+1)&2);
  m.ticks++;
  if(horizontal) p.direction=horizontal;
  if(up && (m.state===1||m.state===2||((m.state===4||m.state===10)&&p.mp>0))) { m.state=3;m.vy=-10;m.ticks=0;m.hover=0; }
  if(m.state===1||m.state===2) {
    m.vx=horizontal*4; m.state=horizontal?2:1;
    m.pose=horizontal?((m.ticks%10)>>1)+2:m.ticks%15<5?0:1;
    if(!grounded()) { m.state=4;m.vy=0; }
  } else if(m.state===3) {
    m.vx=horizontal*4;
    if(up&&p.mp>0&&m.ticks<8&&m.vy>-4) m.vy=-7;
    m.pose=7;
  } else if(m.state===4) {
    m.vx=horizontal*4; m.vy=Math.min(8,m.vy+1);m.pose=12;
    if(horizontal&&p.mp>0&&m.ticks>5&&m.vy>6) {m.state=10;m.vy=0;m.ticks=0;}
  } else {
    m.vx=horizontal*5;
    m.pose=horizontal?8:7;
    if(!horizontal) { if(m.hover>0&&!down) {m.hover--;m.vy=0;} else {m.state=4;m.vy=0;m.ticks=0;} }
    if(down) {m.state=4;m.vy=4;m.hover=0;}
  }
  const oldY=p.y;
  p.x+=m.vx*((at(p.x,p.y-1)&64)?0.5:1);
  if(m.vx>0&&(at(p.x+11,p.y-1)&4)) {p.x=Math.floor((p.x+11)/24)*24-11;m.vx=0;}
  if(m.vx<0&&(at(p.x-12,p.y-1)&8)) {p.x=Math.floor((p.x-12)/24)*24+24+11;m.vx=0;}
  p.x=Math.max(1,Math.min(map.width*24-1,p.x));
  p.y+=m.vy;
  if(m.state===3) {
    m.vy=Math.min(0,m.vy+1);
    if(m.vy===0) {m.state=10;m.ticks=0;m.vx=p.direction*4;p.y=Math.floor(p.y/24)*24+12;m.hover=30;}
  }
  if(m.vy>=0) {
    // Only cross a floor from above; never snap to a platform above the feet.
    for(let row=Math.ceil(oldY/24);row*24<=p.y+3;row++) {
      if(at(p.x,row*24)&2) {p.y=row*24;m.state=horizontal?2:1;m.vx=horizontal*4;m.vy=0;m.hover=0;break;}
    }
  }
  if(p.y<24||(m.vy<0&&(at(p.x,p.y-24)&8192))) {p.y=Math.max(24,p.y);m.vy=0;m.state=4;m.ticks=0;}
  p.y=Math.min(map.height*24-1,p.y);
  p.moving=!!horizontal;p.airborne=m.state===3||m.state===4||m.state===10;p.velocityY=m.vy;p.pose=m.pose;
}
