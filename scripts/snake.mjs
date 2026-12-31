import {readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const asset = name => new URL('../assets/' + name, import.meta.url);
const dayMs = 86400000;
const pink = '#ff93bd';
const colors = ['#422872', '#db9759', '#fabb55', '#ffcd67', '#fff19a'];

// The public calendar is also available without an account or API key.
export function calendar(html) {
  const days = new Map();
  for (const [cell] of html.matchAll(/<td\b[^>]*data-date="[^"]+"[^>]*>/gi)) {
    const date = cell.match(/data-date="(\d{4}-\d\d-\d\d)"/)?.[1];
    const level = cell.match(/data-level="([0-4])"/)?.[1];
    if (date && level != null) days.set(date, Number(level));
  }
  const sorted = [...days].sort(([a],[b]) => a.localeCompare(b));
  assert(sorted.length >= 360 && sorted.length <= 378, '日历不完整，保留原有动画');
  const start = Date.parse(sorted[0][0]);
  const offset = new Date(start).getUTCDay();
  const tiles = new Map();
  for (const [index,[date,level]] of sorted.entries()) {
    const day = (Date.parse(date)-start)/dayMs;
    assert.equal(day, index, '公开日历日期不连续');
    if (level) tiles.set(Math.floor((day+offset)/7)+','+((day+offset)%7),{level,date});
  }
  return {tiles, cols:Math.ceil((sorted.length+offset)/7), last:sorted.at(-1)[0]};
}

// A wave in either half of the board, with the far edges joining the two paths.
export function route(cols,tiles) {
  const points = [];
  const push = (x,y) => points.push([x,y]);
  const vertical = (x,y,end) => {
    for(let r=y; r!==end;){ r += Math.sign(end-r); push(x,r) }
  };
  function sweep(start,step,rows) {
    let y=rows[0];
    for (let i=0;i<cols;i++) {
      const x = start + step*i;
      if (i || !points.length) push(x,y);
      else vertical(x,points.at(-1)[1],y);
      if (i === 0 || i === cols-1) continue;
      const active = rows.filter(r => tiles.has(x+','+r));
      const next = active.length ? active.sort((a,b)=>Math.abs(y-b)-Math.abs(y-a))[0]
        : i%3===0 ? rows[[0,1,3,2,0,3,1,2,3,0,2,1][(i/3)%12] % rows.length] : y;
      vertical(x,y,next);
      y=next;
    }
  }
  sweep(0,1,[1,3,0,2]);
  sweep(cols-1,-1,[5,4,6]);
  vertical(0,points.at(-1)[1],points[0][1]+1);
  const seen = new Set(points.map(String));
  // If weeks have several active days, visit the whole board in horizontal sweeps.
  if ([...tiles.keys()].some(k=>!seen.has(k)) || seen.size !== points.length) {
    points.length=0;
    for (let y=0;y<6;y++) {
      for (let i=1;i<cols;i++) {
        const x=y%2 ? cols-i : i;
        push(x,y);
        if(y===5 && (cols-x)%2===1 && x>1) {
          push(x,6); push(x-1,6);
        }
      }
    }
    if (cols%2===0) push(1,6);
    for(let y=6;y>=0;y--) push(0,y);
  }
  const unique = new Set(points.map(String));
  assert.equal(unique.size,points.length);
  assert([...tiles.keys()].every(k=>unique.has(k)));
  for(let i=0;i<points.length;i++) {
    const [x,y]=points[i], [u,v]=points[(i+1)%points.length];
    assert(Math.hypot(x-u,y-v)<=1.42 && x>=0 && x<cols && y>=0 && y<7);
  }
  const start=points.findIndex(([x,y])=>x>=Math.floor(cols*.36) && y<4);
  return points.slice(start).concat(points.slice(0,start));
}

export async function render({tiles,cols,last}) {
  const points=route(cols,tiles), n=points.length;
  const pitch=1060/cols, tick=0.116, duration=n*tick;
  const seconds=t=>Number(t.toFixed(5))+'s';
  const pct=i=>Number((100*i/n).toFixed(5))+'%';
  const xy=([x,y])=>[Number((31+pitch*(x+.5)).toFixed(2)),94+21*y];
  const direction=i=>{
    const [x,y]=points[i%n], [u,v]=points[(i+1)%n];
    return Math.round(Math.atan2(v-y,u-x)*180/Math.PI);
  };
  const header=(await readFile(asset('night.png'))).toString('base64');
  const frames=[], turns=[], food=[], snake=[], cells=[];
  for(let y=0;y<7;y++)for(let x=0;x<cols;x++){
    const [cx,cy]=xy([x,y]);
    cells.push('<use xlink:href="#cell" x="'+cx+'" y="'+cy+'"/>');
  }
  // All movable pieces share one clock, including the meal and its sparkles.
  let lastStar=-4;
  for(let i=0;i<=n;i++) {
    const [x,y]=xy(points[i%n]);
    if (i===0 || i===n || direction(i-1)!==direction(i)) {
      frames.push(pct(i)+'{transform:translate('+x+'px,'+y+'px)}');
      turns.push(pct(i)+'{transform:rotate('+direction(i)+'deg)}');
    }
    if(i===n)break;
    const day=tiles.get(String(points[i]));
    if(!day && i-lastStar<6) continue;
    lastStar=i;
    const delay=seconds((i-n)*tick);
    const pellet=day ?
      '<title>'+day.date+'</title><rect x="-8" y="-8" width="16" height="16" rx="2" fill="'+colors[day.level]+'"/><path fill="#fff3ac" d="M-6 -6h10v2h-8v6h-2z"/>'
      : '<use xlink:href="#star"/>';
    food.push('<g transform="translate('+x+' '+y+')"><g class="'+(day?'day':'bonus')+'" style="animation-delay:'+delay+'">'+pellet+'</g><use xlink:href="#burst" class="burst" style="animation-delay:'+delay+'"/></g>');
  }
  for(let i=16;i>0;i--){
    const width=i>10 ? 14-(i-10)*1.35 : 14;
    const color=i%3===0?'#d8c4ff':i%3===1?'#ba9cf9':'#f3e9ff';
    snake.push('<g class="travel" style="animation-delay:'+seconds((i*.46-n)*tick)+'"><rect x="'+(-width/2)+'" y="'+(-width/2)+'" width="'+width+'" height="'+width+'" rx="3" fill="'+color+'"/></g>');
  }
  const label='dragon-CoCo · '+last+' · '+tiles.size+' 个活跃日，金色为公开贡献，粉色为额外星星';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1122" height="252" viewBox="0 0 1122 252" role="img">
<title>${label}</title>
<style>
  @keyframes travel{${frames.join('')}}
  @keyframes face{${turns.join('')}}
  @keyframes bite{0%,${pct(16)}{opacity:0} ${pct(19)}{opacity:1} 99.93%{opacity:1} 100%{opacity:0}}
  @keyframes snack{0%,${pct(n-36)}{opacity:0} ${pct(n-32)},99.94%{opacity:1} 100%{opacity:0}}
  @keyframes burst{0%{opacity:1;transform:scale(.65)} ${pct(2.5)}{opacity:0;transform:scale(1.45)} 100%{opacity:0}}
  @keyframes flick{0%,60%{transform:scaleX(.35)} 72%,100%{transform:scaleX(1)}}
  .travel,.day,.bonus,.burst,.face{animation:travel ${seconds(duration)} linear infinite}
  .face{animation-name:face;animation-timing-function:steps(1)}
  .day{animation-name:bite}
  .bonus{animation-name:snack}
  .burst{animation-name:burst}
  .tongue{animation:flick .52s steps(2) infinite;transform-origin:9px 0}
  @media(prefers-reduced-motion:reduce){
    *{animation:none!important}.burst,.bonus,.travel{display:none}
  }
</style>
<defs>
  <g id="cell"><rect x="-8" y="-8" width="16" height="16" rx="2.2" fill="#42296c"/><path d="M-7 5V-6H6" stroke="#543578" fill="none" stroke-width="1.5"/></g>
  <g id="star"><path fill="${pink}" d="M-2 -8h4v4h2v2h4v4H4v2H2v4h-4V4h-2V2h-4v-4h4v-2h2Z"/><path fill="#fff2bb" d="M-2 -2h4v4h-4z"/></g>
  <g id="burst" fill="#ffcf82"><path d="M-13 -14h4v4h-4zM10 -12h4v4h-4zM-13 10h4v4h-4zM10 9h4v4h-4z"/></g>
  <linearGradient id="board" x2="0" y2="1"><stop stop-color="#201640"/><stop offset="1" stop-color="#17102e"/></linearGradient>
</defs>
<rect width="1122" height="252" fill="#100d21"/>
<image xlink:href="data:image/png;base64,${header}" width="1122" height="56"/>
<path d="M23 55H1099V60H1105V66H1110V221H1105V228H1099V233H23V228H17V221H12V66H17V60H23Z" fill="url(#board)" stroke="#d5a8ed" stroke-width="5"/>
<path d="M25 60H1096V65H1101" stroke="#fff0ff" stroke-width="2" fill="none"/>
<rect x="810" y="2" width="312" height="44" fill="#100d21"/>
<g font-family="Microsoft Yahei, PingFang SC, sans-serif" font-weight="bold" font-size="22" fill="#efdbff">
 <rect x="832" y="16" width="17" height="17" rx="2" fill="#ffce66"/><text x="858" y="33">${tiles.size} 个活跃日</text>
 <use xlink:href="#star" x="1022" y="25"/><text x="1040" y="33">星星</text>
</g>
${cells.join('')}
${food.join('\n')}
${snake.join('\n')}
<g class="travel"><g class="face">
 <path class="tongue" d="M9 0h8v-3h3M17 0v3h3" fill="none" stroke="#ff91b6" stroke-width="2.5"/>
 <path d="M-10 -7h4v-4h12v3h4V8H6v3H-6V7h-4Z" fill="#f9eeff" stroke="#be98f8" stroke-width="2"/>
 <path d="M1 -7h4v4H1ZM1 3h4v4H1Z" fill="#351b50"/>
 <path d="M-5 -8h3v2h-3ZM-5 6h3v2h-3Z" fill="#ff9ec5"/>
</g></g>
</svg>\n`;
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
  let html;
  if (process.argv[2]) html=await readFile(process.argv[2],'utf8');
  else {
    const res=await fetch('https://github.com/users/dragon-CoCo/contributions',{signal:AbortSignal.timeout(30000)});
    if(!res.ok)throw new Error('GitHub HTTP '+res.status);
    html=await res.text();
  }
  const data=calendar(html);
  const svg=await render(data);
  await writeFile(asset('snake.svg'),svg);
  console.log(data.last, data.tiles.size, '个公开活跃日');
}
