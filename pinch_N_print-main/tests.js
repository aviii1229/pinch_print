"use strict";
const assert=require("node:assert/strict");
const m=require("./script.js");
let tests=0;
function test(name,fn){fn();tests++;console.log("PASS",name);}
test("free crop normalizes reversed corners",()=>assert.deepEqual(m.cropBox({x:90,y:80},{x:10,y:20},100,100),{x:10,y:20,w:80,h:60}));
test("clamp coordinates to frame",()=>assert.deepEqual(m.cropBox({x:-50,y:-15},{x:150,y:120},100,80),{x:0,y:0,w:100,h:80}));
test("square crop remains centered inside hand rectangle",()=>assert.deepEqual(m.cropBox({x:10,y:10},{x:90,y:50},100,100,1),{x:30,y:10,w:40,h:40}));
test("wide crop preserves ratio",()=>{const r=m.centerCrop(640,480,16/9);assert.equal(r.w,640);assert.equal(r.h,360);assert.equal(r.y,60);});
test("free manual crop preserves whole image",()=>assert.deepEqual(m.centerCrop(800,600),{x:0,y:0,w:800,h:600}));
test("zero area crop stays finite",()=>assert.deepEqual(m.cropBox({x:5,y:5},{x:5,y:5},100,100,1),{x:5,y:5,w:0,h:0}));
test("hold stability distinguishes motion",()=>{const a={x:20,y:20,w:40,h:40};assert(m.stable(a,{...a,x:22},10));assert(!m.stable(a,{...a,x:40},10));});
function hand(){return Array.from({length:21},()=>({x:0,y:0}));}
test("pinch score normalized against hand size",()=>{const p=hand();p[9]={x:0,y:1};p[4]={x:.1,y:.6};p[8]={x:.2,y:.6};assert(Math.abs(m.pinchScore(p)-.1)<1e-9);const q=p.map(v=>({x:v.x*.3,y:v.y*.3}));assert(Math.abs(m.pinchScore(q)-.1)<1e-9);});
test("open palm and clenched fist separate",()=>{const p=hand();for(const i of [8,12,16,20]){p[i-2]={x:0,y:.5};p[i]={x:0,y:.9};}assert(m.openPalm(p));assert(!m.clenched(p));for(const i of [8,12,16,20])p[i]={x:0,y:.3};assert(!m.openPalm(p));assert(m.clenched(p));});
test("every export layout has correct bounds and no overlaps",()=>{for(let n=1;n<=4;n++)for(const layout of ["grid","strip","row"]){const g=m.collageGeometry(n,layout,480,18,32,66);assert.equal(g.positions.length,n);for(const [i,r] of g.positions.entries()){assert(r.x>=0&&r.y>=0&&r.x+r.w<=g.width&&r.y+r.h<=g.height);for(const s of g.positions.slice(i+1)){assert(r.x+r.w<=s.x||s.x+s.w<=r.x||r.y+r.h<=s.y||s.y+s.h<=r.y);}}}});
test("three-photo grid centers final image",()=>{const g=m.collageGeometry(3,"grid");assert.equal(g.positions[2].x+g.positions[2].w/2,g.width/2);});
test("rejects empty or overfilled collection",()=>{assert.throws(()=>m.collageGeometry(0,"grid"));assert.throws(()=>m.collageGeometry(5,"grid"));});
console.log(tests+" tests passed.");
