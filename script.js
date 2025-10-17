// ========== ZÁKLAD ==========
const W = 360, H = 640;
const ROAD_W = 260;
const ROAD_X = (W - ROAD_W)/2;
const LANES = 3, LANE_W = ROAD_W / LANES;

const CAR_W = 32, CAR_H = 54;
const OBST_W = 36, OBST_H = 36;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const scoreEl = document.getElementById('score');
const bestEl  = document.getElementById('best');
const speedEl = document.getElementById('speed');
const pauseBtn   = document.getElementById('pauseBtn');
const restartBtn = document.getElementById('restartBtn');
const diffSelect = document.getElementById('difficulty');
const effectsEl  = document.getElementById('effects');

// Presety obtížnosti
const DIFF = {
  easy:   { maxRowObstacles:1, rowCooldown:[0.7,1.0], speedMulCap:2.2, growth:0.035, accel:17, damping:0.88, hitboxPad:4, powerRate:0.16 },
  normal: { maxRowObstacles:2, rowCooldown:[0.55,0.85], speedMulCap:2.8, growth:0.050, accel:16, damping:0.89, hitboxPad:3, powerRate:0.12 },
  hard:   { maxRowObstacles:2, rowCooldown:[0.45,0.75], speedMulCap:3.2, growth:0.065, accel:15, damping:0.90, hitboxPad:2, powerRate:0.10 }
};
const current = {...DIFF.normal};

// Stav
const state = {
  running:true, gameOver:false, t:0,
  score:0, best:0, scoreMul:1,
  baseSpeed:180, speedMul:1,
  car:{ x: laneX(1)-CAR_W/2, y:H-100, vx:0, lane:1, scale:1 },
  input:{ left:false, right:false },
  obstacles:[], powers:[], particles:[],
  laneOffset:0, rowCd:0,
  // efekty (sekundy)
  shield:0, slowmo:0, magnet:0, turbo:0, ghost:0, shrink:0,
  extraLife:0,
  diff:'normal'
};

// Power-upy (typ, barva, trvání, ikonka)
const POWER_META = {
  shield:{color:'#7dd3fc', dur:6,  icon:'🛡', label:'Štít'},
  slow:  {color:'#fde68a', dur:3.5,icon:'⏳', label:'Zpomal'},
  magnet:{color:'#a855f7', dur:6,  icon:'🧲', label:'Magnet'},
  turbo: {color:'#4ade80', dur:4,  icon:'💨', label:'Turbo'},
  life:  {color:'#f472b6', dur:0,  icon:'💖', label:'Život'},
  ghost: {color:'#93c5fd', dur:2.6,icon:'👻', label:'Ghost'},
  nuke:  {color:'#fca5a5', dur:0,  icon:'💥', label:'Nuke'},
  shrink:{color:'#60a5fa', dur:6,  icon:'🔻', label:'Shrink'},
  bonus: {color:'#ffe08a', dur:0,  icon:'⭐', label:'Bonus'},
};

// Váhy výskytu
const POWER_WEIGHTS = [
  ['shield',3], ['slow',3], ['magnet',2], ['turbo',2],
  ['life',1], ['ghost',1.3], ['nuke',0.8], ['shrink',1.2], ['bonus',1.5]
];

// ========== UTIL ==========
function laneX(i){ return ROAD_X + i*LANE_W + LANE_W/2; }
function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }
function rand(a,b){ return a + Math.random()*(b-a); }
function shuffle(a){ for(let i=a.length-1;i>0;i--){ const j=(Math.random()*(i+1))|0; [a[i],a[j]]=[a[j],a[i]] } return a; }
function pickWeighted(pairs){
  const sum = pairs.reduce((s,[,w])=>s+w,0); let r = Math.random()*sum;
  for(const [t,w] of pairs){ if((r-=w)<0) return t; }
  return pairs[0][0];
}
function rectsOverlap(ax,ay,aw,ah, bx,by,bw,bh){
  // zmenšíme hitbox (a u shrink i auto)
  const pad = current.hitboxPad + (state.shrink>0?2:0);
  ax+=pad; ay+=pad; aw-=2*pad; ah-=2*pad; bx+=pad; by+=pad; bw-=2*pad; bh-=2*pad;
  return ax<bx+bw && ax+aw>bx && ay<by+bh && ay+ah>by;
}
function getCss(name){ return getComputedStyle(document.documentElement).getPropertyValue(name); }

// ========== BEST SKÓRE ==========
function bestKey(){ return `neonroad-best-${state.diff}`; }
function loadBest(){ try{ state.best = +(localStorage.getItem(bestKey())||0); }catch{} bestEl.textContent = state.best||0; }
function saveBest(){ if(state.score>state.best){ state.best=Math.floor(state.score); bestEl.textContent=state.best; try{localStorage.setItem(bestKey(),state.best)}catch{} }}

// ========== OBTÍŽNOST ==========
function setDifficulty(level){
  state.diff = level; Object.assign(current, DIFF[level]||DIFF.normal); loadBest();
  try{ localStorage.setItem('neonroad-diff', level); }catch{}
}
(function initDiff(){ let d=null; try{d=localStorage.getItem('neonroad-diff')}catch{}; d = (d&&DIFF[d])?d:(diffSelect?diffSelect.value:'normal'); if(diffSelect) diffSelect.value=d; setDifficulty(d); })();

// ========== VSTUPY ==========
window.addEventListener('keydown', e=>{
  if(e.code==='ArrowLeft'||e.code==='KeyA'){ state.input.left=true;  tryLane(-1); }
  if(e.code==='ArrowRight'||e.code==='KeyD'){ state.input.right=true; tryLane(+1); }
  if(e.code==='Space') togglePause();
  if(e.code==='KeyR') restart();
});
window.addEventListener('keyup', e=>{
  if(e.code==='ArrowLeft'||e.code==='KeyA') state.input.left=false;
  if(e.code==='ArrowRight'||e.code==='KeyD') state.input.right=false;
});
let dragging=false,lastX=0;
canvas.addEventListener('pointerdown', e=>{ dragging=true; lastX=e.clientX; });
window.addEventListener('pointerup', ()=> dragging=false);
window.addEventListener('pointermove', e=>{
  if(!dragging) return;
  const dx = e.clientX - lastX; lastX = e.clientX;
  state.car.vx += dx*0.02 * (state.turbo>0?1.2:1.0);
});
if(pauseBtn) pauseBtn.addEventListener('click', togglePause);
if(restartBtn) restartBtn.addEventListener('click', restart);
if(diffSelect) diffSelect.addEventListener('change', e=>{ setDifficulty(e.target.value); state.rowCd=0.1; });

// ========== OVLÁDÁNÍ ==========
function togglePause(){ if(state.gameOver){ restart(); return; } state.running=!state.running; if(pauseBtn) pauseBtn.textContent = state.running?'⏸︎ Pauza':'▶︎ Pokračovat'; }
function tryLane(dir){
  const target = clamp(state.car.lane + dir, 0, LANES-1);
  if(target!==state.car.lane){
    state.car.lane = target;
    const tx = laneX(target) - CAR_W/2;
    const impulse = (tx - state.car.x) * 6;
    state.car.vx += impulse * 0.015 * (state.turbo>0?1.25:1.0);
  }
}

// ========== POWER-UPY ==========
function spawnPower(yStart=-OBST_H*1.5){
  const type = pickWeighted(POWER_WEIGHTS);
  const lane = (Math.random()*LANES)|0;
  const x = laneX(lane) - 14;
  state.powers.push({x, y:yStart, w:28, h:28, vy: state.baseSpeed*0.8, vx:0, type});
}

function applyPower(p){
  const meta = POWER_META[p.type];
  switch(p.type){
    case 'shield': state.shield = Math.max(state.shield, meta.dur); flashHex(meta.color); break;
    case 'slow':   state.slowmo = Math.max(state.slowmo, meta.dur); flashHex(meta.color); break;
    case 'magnet': state.magnet = Math.max(state.magnet, meta.dur); flashHex(meta.color); break;
    case 'turbo':  state.turbo  = Math.max(state.turbo,  meta.dur); state.scoreMul=2; flashHex(meta.color); break;
    case 'life':   state.extraLife = Math.min(3, state.extraLife+1); burst(state.car.x+CAR_W/2, state.car.y+CAR_H/2, 26, meta.color); flashHex(meta.color); break;
    case 'ghost':  state.ghost  = Math.max(state.ghost,  meta.dur); flashHex(meta.color); break;
    case 'nuke':   burst(W/2, H/2, 60, meta.color); state.obstacles.length=0; flashHex(meta.color); break;
    case 'shrink': state.shrink = Math.max(state.shrink, meta.dur); flashHex(meta.color); break;
    case 'bonus':  const add = (200 + Math.random()*300)|0; state.score += add; floatingText(`+${add}`, state.car.x+CAR_W/2, state.car.y-10, meta.color); flashHex(meta.color); break;
  }
}

function updateEffectsHUD(){
  const list = [];
  const push = (key, secs) => {
    if(secs>0){ const m=POWER_META[key]; list.push({icon:m.icon,label:m.label,color:m.color,secs}); }
  };
  push('shield', state.shield); push('slow', state.slowmo); push('magnet', state.magnet);
  push('turbo', state.turbo); push('ghost', state.ghost); push('shrink', state.shrink);
  // extraLife zvlášť
  effectsEl.innerHTML = [
    ...list.map(e => `<div class="effect" style="border-color:${e.color}66">
        <span>${e.icon}</span><span>${e.label}</span>
        <div class="bar"><span style="width:${Math.min(100, (e.secs/POWER_META[[...Object.keys(POWER_META)].find(k=>POWER_META[k].label===e.label)].dur)*100)}%"></span></div>
      </div>`),
    state.extraLife>0 ? `<div class="effect" style="border-color:#f472b666"><span>💖</span><span>Život ×${state.extraLife}</span></div>` : ''
  ].join('');
}

// ========== SPAWN ŘAD ==========
function spawnRow(){
  const hole = (Math.random()*LANES)|0;
  const available = [...Array(LANES).keys()].filter(i=>i!==hole);
  const lanes = shuffle(available).slice(0, current.maxRowObstacles);
  const y = -OBST_H - rand(10,40);
  for(const li of lanes){
    const x = laneX(li) - OBST_W/2;
    const vy = state.baseSpeed * (0.95 + Math.random()*0.25) * state.speedMul;
    state.obstacles.push({x,y,w:OBST_W,h:OBST_H,vy});
  }
  if(Math.random() < current.powerRate){ spawnPower(y - 40); }
  state.rowCd = rand(...current.rowCooldown) / Math.max(1, state.speedMul*0.85);
}

// ========== EFEKTY ==========
function burst(x,y,n=24,color='#ffd166'){
  for(let i=0;i<n;i++) state.particles.push({x,y, vx:rand(-2,2), vy:rand(-3,1), life:rand(0.4,0.9), color});
}
let flashTime=0, flashColor=[255,255,255];
function flashHex(hex){
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  const r=parseInt(m[1],16), g=parseInt(m[2],16), b=parseInt(m[3],16);
  flashTime=0.18; flashColor=[r,g,b];
}
const floaters=[];
function floatingText(text,x,y,color='#fff'){ floaters.push({text,x,y,vy:-30,life:1,color}); }

// ========== KRESLENÍ ==========
function drawRoad(dt){
  // pozadí — jemný „parallax“
  ctx.fillStyle = '#0c1120'; ctx.fillRect(0,0,W,H);
  const t = state.t * (60 + 80*state.speedMul);
  ctx.fillStyle = '#0b1220';
  for(let i=0;i<10;i++){
    const y = (t + i*80) % (H+80) - 80;
    ctx.fillRect(ROAD_X-20, y, 10, 30);
    ctx.fillRect(ROAD_X+ROAD_W+10, y+20, 10, 30);
  }
  // silnice
  const grd = ctx.createLinearGradient(ROAD_X,0,ROAD_X+ROAD_W,0);
  grd.addColorStop(0, getCss('--road1')); grd.addColorStop(1, getCss('--road2'));
  ctx.fillStyle = grd; ctx.fillRect(ROAD_X, 0, ROAD_W, H);

  // pruhové čáry
  state.laneOffset += dt * 240 * state.speedMul * (state.slowmo>0 ? 0.55 : 1);
  const dashH=24, gap=24, step = dashH+gap; ctx.fillStyle = getCss('--lane');
  for(let lane=1; lane<LANES; lane++){
    const x = ROAD_X + lane*LANE_W;
    for(let y=-dashH + (state.laneOffset % step); y<H; y+=step) ctx.fillRect(x-2, y, 4, dashH);
  }
}

function drawCar(){
  const {x,y} = state.car;
  // glow
  ctx.shadowColor = getCss('--car-glow'); ctx.shadowBlur = 18;
  ctx.globalAlpha = 1;
  // stín
  ctx.globalAlpha = .25; ctx.fillStyle = '#000'; ctx.fillRect(x+3,y+6,CAR_W,CAR_H); ctx.globalAlpha = 1;
  // tělo
  ctx.fillStyle = getCss('--car'); roundRect(x,y,CAR_W,CAR_H,8,true,false);
  // okna
  ctx.fillStyle = '#1e293b'; roundRect(x+6,y+8,CAR_W-12,10,4,true,false); roundRect(x+6,y+24,CAR_W-12,8,3,true,false);
  ctx.shadowBlur = 0;

  // indikátory
  if(state.ghost>0){ ctx.globalAlpha=.38; ctx.strokeStyle='#93c5fd'; ctx.lineWidth=3; ctx.beginPath(); ctx.ellipse(x+CAR_W/2,y+CAR_H/2,CAR_W*0.74,CAR_H*0.64,0,0,Math.PI*2); ctx.stroke(); ctx.globalAlpha=1; }
  if(state.shield>0){ ctx.globalAlpha=.28; ctx.strokeStyle='#7dd3fc'; ctx.lineWidth=3; ctx.beginPath(); ctx.ellipse(x+CAR_W/2,y+CAR_H/2,CAR_W*0.7,CAR_H*0.6,0,0,Math.PI*2); ctx.stroke(); ctx.globalAlpha=1; }
  if(state.turbo>0){ ctx.globalAlpha=.2; ctx.fillStyle='#4ade80'; ctx.fillRect(x-6,y+CAR_H-4,CAR_W+12,8); ctx.globalAlpha=1; }
}

function drawObstacles(){ ctx.fillStyle = getCss('--obst'); state.obstacles.forEach(o=> roundRect(o.x,o.y,o.w,o.h,6,true,false)); }

function drawPowers(){
  for(const p of state.powers){
    ctx.save(); ctx.translate(p.x+p.w/2,p.y+p.h/2); ctx.globalAlpha=.96;
    const meta=POWER_META[p.type]||{color:getCss('--power')};
    ctx.fillStyle = meta.color; ctx.beginPath(); ctx.arc(0,0,12,0,Math.PI*2); ctx.fill();
    ctx.fillStyle = '#0b1220'; ctx.font='bold 12px system-ui'; ctx.textAlign='center'; ctx.textBaseline='middle';
    const icon = (meta.icon)||'★'; ctx.fillText(icon,0,1);
    ctx.restore();
  }
}

function drawParticles(dt){
  for(let i=state.particles.length-1;i>=0;i--){
    const p = state.particles[i]; p.life-=dt; p.x+=p.vx; p.y+=p.vy; p.vy+=12*dt;
    if(p.life<=0){ state.particles.splice(i,1); continue; }
    ctx.globalAlpha = Math.max(0,p.life); ctx.fillStyle = p.color||'#ffd166'; ctx.fillRect(p.x,p.y,3,3); ctx.globalAlpha=1;
  }
  // plovoucí texty
  for(let i=floaters.length-1;i>=0;i--){
    const f=floaters[i]; f.life-=dt; f.y += f.vy*dt; if(f.life<=0){floaters.splice(i,1); continue;}
    ctx.globalAlpha = Math.max(0,f.life); ctx.fillStyle=f.color; ctx.font='bold 14px system-ui'; ctx.textAlign='center'; ctx.fillText(f.text,f.x,f.y); ctx.globalAlpha=1;
  }
}

function roundRect(x,y,w,h,r,fill=true,stroke=false){
  const rr=Math.min(r,Math.min(w,h)/2); ctx.beginPath();
  ctx.moveTo(x+rr,y); ctx.arcTo(x+w,y,x+w,y+h,rr); ctx.arcTo(x+w,y+h,x,y+h,rr);
  ctx.arcTo(x,y+h,x,y,rr); ctx.arcTo(x,y,x+w,y,rr);
  if(fill) ctx.fill(); if(stroke) ctx.stroke();
}

// ========== SMYČKA ==========
let last = performance.now();
requestAnimationFrame(function loop(now){
  let dt = Math.min(0.033, Math.max(0,(now-last)/1000)); last=now;
  if(state.running && !state.gameOver) update(dt);
  render(dt);
  requestAnimationFrame(loop);
});

function update(dt){
  // trvání efektů
  const slow = state.slowmo>0 ? 0.55 : 1.0;
  if(state.slowmo>0) state.slowmo=Math.max(0,state.slowmo-dt);
  if(state.magnet>0) state.magnet=Math.max(0,state.magnet-dt);
  if(state.turbo>0){ state.turbo=Math.max(0,state.turbo-dt); if(state.turbo===0) state.scoreMul=1; }
  if(state.ghost>0) state.ghost=Math.max(0,state.ghost-dt);
  if(state.shrink>0) state.shrink=Math.max(0,state.shrink-dt);

  state.t += dt;
  state.score += dt * 10 * state.speedMul * state.scoreMul;
  scoreEl.textContent = Math.floor(state.score);

  state.speedMul = Math.min(current.speedMulCap, 1 + state.t*current.growth);
  speedEl.textContent = state.speedMul.toFixed(1);

  // auto
  const turboBoost = state.turbo>0 ? 1.25 : 1.0;
  const maxVx = 190 * turboBoost;
  if(state.input.left)  state.car.vx -= current.accel * turboBoost;
  if(state.input.right) state.car.vx += current.accel * turboBoost;
  state.car.vx = clamp(state.car.vx,-maxVx,maxVx);
  state.car.x  += state.car.vx*dt;
  state.car.vx *= current.damping;
  state.car.x   = clamp(state.car.x, ROAD_X+4, ROAD_X+ROAD_W - CAR_W - 4);

  // spawn řad
  state.rowCd -= dt;
  if(state.rowCd<=0) spawnRow();

  // překážky
  for(let i=state.obstacles.length-1;i>=0;i--){
    const o=state.obstacles[i];
    o.y += o.vy * dt * slow;
    if(o.y > H+50){ state.obstacles.splice(i,1); continue; }
    if(rectsOverlap(state.car.x,state.car.y,CAR_W,CAR_H,o.x,o.y,o.w,o.h)){
      if(state.ghost>0){ // úplná imunita
        burst(o.x+o.w/2,o.y+o.h/2,22,'#93c5fd'); state.obstacles.splice(i,1); continue;
      }
      if(state.shield>0){
        state.shield = Math.max(0, state.shield-1.2);
        burst(o.x+o.w/2,o.y+o.h/2,26,'#7dd3fc'); state.obstacles.splice(i,1);
      } else if(state.extraLife>0){
        state.extraLife -= 1;
        state.ghost = Math.max(state.ghost, 1.0); // krátké iframes
        burst(o.x+o.w/2,o.y+o.h/2,26,'#f472b6'); state.obstacles.splice(i,1);
      } else { crash(); break; }
    }
  }

  // power-upy
  const sceneVy = state.baseSpeed * 0.8 * state.speedMul * slow;
  for(let i=state.powers.length-1;i>=0;i--){
    const p = state.powers[i];
    // magnet
    if(state.magnet>0){
      const cx=state.car.x+CAR_W/2, cy=state.car.y+CAR_H/2;
      const px=p.x+p.w/2, py=p.y+p.h/2; const dx=cx-px, dy=cy-py; const dist=Math.hypot(dx,dy)||1;
      const pull = clamp(230/dist,0,7); p.vx += (dx/dist)*pull; p.vy = sceneVy - 40;
    } else { p.vx *= .92; p.vy = sceneVy; }
    p.x += p.vx*dt; p.y += p.vy*dt;

    if(p.y>H+50){ state.powers.splice(i,1); continue; }
    if(rectsOverlap(state.car.x,state.car.y,CAR_W,CAR_H,p.x,p.y,p.w,p.h)){
      applyPower(p); state.powers.splice(i,1);
    }
  }

  // doznění štítu (vizuál)
  if(state.shield>0) state.shield = Math.max(0, state.shield - dt*0.15);

  // HUD efektů
  updateEffectsHUD();
}

function render(dt){
  drawRoad(dt);
  drawObstacles();
  drawPowers();
  drawCar();
  drawParticles(dt);

  // záblesk
  if(flashTime>0){
    flashTime-=dt; const a=Math.max(0,Math.min(.26,flashTime/0.18*.26));
    ctx.fillStyle=`rgba(${flashColor[0]},${flashColor[1]},${flashColor[2]},${a})`; ctx.fillRect(0,0,W,H);
  }

  if(state.gameOver){
    ctx.save();
    ctx.fillStyle='rgba(0,0,0,.55)'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle='#e5e7eb'; ctx.font='bold 26px system-ui'; ctx.textAlign='center';
    ctx.fillText('Bum! Konec hry', W/2, H/2 - 14);
    ctx.font='16px system-ui';
    ctx.fillText('Skóre: '+Math.floor(state.score), W/2, H/2 + 10);
    ctx.fillText('↻ R nebo „Restart“', W/2, H/2 + 34);
    ctx.restore();
  }
}

// ========== KOLIZE/RESTART ==========
function crash(){ saveBest(); state.gameOver=true; state.running=false; if(pauseBtn) pauseBtn.textContent='▶︎ Pokračovat'; burst(state.car.x+CAR_W/2,state.car.y+CAR_H/2,42,'#fca5a5'); }
function restart(){
  saveBest();
  state.t=0; state.score=0; state.speedMul=1; state.scoreMul=1;
  state.obstacles.length=0; state.powers.length=0; state.particles.length=0; floaters.length=0;
  state.gameOver=false; state.running=true; state.rowCd=0;
  state.slowmo=0; state.shield=0; state.magnet=0; state.turbo=0; state.ghost=0; state.shrink=0; flashTime=0;
  // extraLife si hráč nechává
  if(pauseBtn) pauseBtn.textContent='⏸︎ Pauza';
  state.car.x = laneX(state.car.lane)-CAR_W/2; state.car.y=H-100; state.car.vx=0;
}

// ========== INIT ==========
(function init(){
  loadBest();
  canvas.tabIndex=0; canvas.focus();
})();

