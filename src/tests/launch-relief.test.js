import test from 'node:test';
import assert from 'node:assert/strict';
import {reliefScene,reliefWave,reliefExit,revealRadius,reliefOpacity,warmInitialPhase,exitMotion,motionLift,reliefExitLift} from '../web/launch-relief.js';

test('readiness begins a short exit from the current pose at every wave phase',()=>{
 for(const warm of [false,true])for(const now of [50,350,750,1200,2200,7000]){
  const scene=reliefScene(1120,740,warm),exit=reliefExit(scene,now);
  assert.equal(scene.fade,warm?220:240);
  assert.ok(exit.end-now<=370.001,'finish is bounded rather than waiting for a whole wave');
  assert.ok(Math.max(...exit.tiles.map(p=>p.exit))-Math.min(...exit.tiles.map(p=>p.exit))>=119,'diagonals visibly hand off instead of fading together');
  for(const piece of exit.tiles){
   assert.ok(piece.exit>=now&&piece.exit<=now+120);assert.equal(piece.opacity,reliefWave(scene,piece,now).opacity);assert.ok(Math.abs(reliefExitLift(piece,now)-reliefWave(scene,piece,now).lift)<.0001);
   assert.equal(reliefOpacity(scene,piece,now),piece.opacity,'opacity starts at the actual current value');
   assert.ok(reliefOpacity(scene,piece,piece.exit+scene.fade*.5)>0);
   assert.ok(reliefOpacity(scene,piece,piece.exit+scene.fade)<.001);
  }
 }
});
test('warm starts backsolve the landing phase from recent loading duration',()=>{
 for(const ms of [200,550,1100])assert.ok(Math.abs(warmInitialPhase(ms)-4*.13+ms/1000-.90)<.001);
});

test('every local diffusion stays outside faces still in the protected half of their fade',()=>{
 for(const size of [[1120,740],[720,550],[1920,1080]])for(const now of [50,750,2200,7000]){
  const scene=reliefScene(...size),exit=reliefExit(scene,now);
  for(const plan of exit.plans)for(let time=plan.begin;time<exit.end;time+=17){
   const radius=revealRadius(plan,time);
   for(const other of exit.tiles)if(time<=other.exit+scene.fade*.5){
    const dx=Math.max(other.x-167-plan.piece.source.x,0,plan.piece.source.x-other.x-167),dy=Math.max(other.y-167-plan.piece.source.y,0,plan.piece.source.y-other.y-167);
    assert.ok(radius<=Math.max(dx,dy)+.001,'a neighboring diffusion must not erase a solid face');
   }
  }
 }
});

test('diffusion expands continuously after releases and finishes with enough clear core coverage',()=>{
 const scene=reliefScene(1120,740),exit=reliefExit(scene,400);
 for(const plan of exit.plans){
  assert.equal(revealRadius(plan,plan.begin),0);
  for(let i=1;i<plan.times.length;i++){
   const change=plan.radii[i]-plan.radii[i-1];assert.ok(change>=-.001);
   assert.ok(change<=scene.outer/scene.diffusion*(plan.times[i]-plan.times[i-1])+.001,'releasing a neighboring face cannot jump the contour');
  }
  assert.ok(Math.abs(revealRadius(plan,exit.end)-scene.outer)<.001);
 }
});

test('successive waves keep tile travel speed with a measured landed pause',()=>{
 for(const warm of [false,true]){
  const scene=reliefScene(1120,740,warm),p=scene.pieces[0];
  assert.equal(scene.period,warm?1000:1600);
  assert.ok(Math.abs(scene.cycle-scene.period-scene.period*.4)<.001);
  assert.ok(Math.abs(reliefWave(scene,p,p.start+scene.period*.5).lift-11)<.001);
  assert.ok(reliefWave(scene,p,p.start+scene.cycle+scene.period*.25).lift>4);
 }
});

test('adaptive sink preserves initial velocity, limits remaining travel and never crosses the resting plane',()=>{
 for(const height of [.001,.1,1,4,11])for(const velocity of [-.03,-.005,0,.005,.03]){
  const m=exitMotion(height,velocity,300);
  assert.equal(motionLift(m,0),height);assert.ok(Math.abs((motionLift(m,.0001)-height)/.0001-velocity)<.0002);
  assert.ok(height-m.target<=4);assert.ok(m.duration<=300);assert.equal(motionLift(m,m.duration),m.target);
  for(let t=0;t<=m.duration;t+=m.duration/100){const h=motionLift(m,t);assert.ok(h>=0);assert.ok(h<=height+1.01,'upward momentum can continue only a small, natural amount');}
 }
 const crest=exitMotion(11,0,300);assert.equal(crest.target,9.8,'a high stationary tile only sinks gently');
});
