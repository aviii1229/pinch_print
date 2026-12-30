const vm=require("node:vm"), fs=require("node:fs"), assert=require("node:assert/strict");
let downloads=[], images=[], raf;
class Node{
  constructor(tag="div"){this.tag=tag;this.children=[];this.attrs={};this.style={};this.dataset={};this.listeners={};this.hidden=false;this.disabled=false;this.classList={toggle(){}};this.value="";}
  addEventListener(type,cb){this.listeners[type]=cb;}
  fire(type,event={target:this}){return this.listeners[type]?.(event);}
  click(){if(this.tag==="a")downloads.push(this.download);else if(!this.disabled){this.onclick?.();return this.fire("click");}}
  setAttribute(k,v){this.attrs[k]=v;}
  removeAttribute(k){delete this.attrs[k];if(k==="src")this.src="";}
  querySelectorAll(tag){return this.children.filter(c=>c.tag===tag);}
  replaceChildren(...children){this.children=children;}
  append(...children){this.children.push(...children);}
  appendChild(child){this.append(child);return child;}
  remove(){}
  getContext(){return new Proxy({},{get:(o,k)=>o[k]||(()=>{}),set:(o,k,v)=>(o[k]=v,true)});}
  toDataURL(){return "data:image/png;base64,fixture";}
}
const html=fs.readFileSync(require("node:path").join(__dirname,"index.html"),"utf8");
const ids={};
for(const match of html.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"/g))ids[match[2]]=new Node(match[1]);
const groups={mode:["gesture","manual"],ratio:["free","1","1.3333333333","1.7777777778"],look:["natural","warm","mono","cool"],delay:["0","3","5"]};
for(const [id,values] of Object.entries(groups))ids[id].children=values.map(value=>{const el=new Node("button");el.dataset.value=value;return el;});
ids.layout.value="grid";ids.backdrop.value="paper";
const document={getElementById:id=>ids[id],createElement:tag=>new Node(tag),head:new Node(),body:new Node(),addEventListener(){}};
class FakeImage{constructor(){this.naturalWidth=800;this.naturalHeight=600;images.push(this);}set src(value){this._src=value;queueMicrotask(()=>this.onload?.());}}
const context={document,window:{addEventListener(){},confirm(){return true;}},navigator:{mediaDevices:{getUserMedia:async()=>{throw Object.assign(new Error("mock"),{name:"NotAllowedError"});}}},Image:FakeImage,URL:{createObjectURL:()=>"blob:fixture",revokeObjectURL(){}},requestAnimationFrame:cb=>{raf=cb;return 1;},cancelAnimationFrame(){},performance:{now:()=>100},setTimeout,clearTimeout,console:{warn(){}},module:{exports:{}}};
vm.runInNewContext(fs.readFileSync(require("node:path").join(__dirname,"script.js"),"utf8"),context);
(async()=>{
  assert(ids.capture.disabled);assert(ids.export.disabled);assert.equal(ids.count.textContent,"0 / 4");assert.equal(ids.gallery.children.length,4);
  await ids.start.click();assert.match(ids.status.textContent,/permission denied/);
  ids.upload.fire("change",{target:{files:[{type:"image/png"}],value:"mock"}});
  await new Promise(r=>setImmediate(r));
  assert.equal(ids.mode.children[1].attrs["aria-pressed"],"true");assert.equal(ids.capture.disabled,false);
  ids.delay.children[0].click();raf();await ids.capture.click();
  assert.equal(ids.review.hidden,false);assert.equal(ids.keep.disabled,false);
  ids.retake.click();assert.equal(ids.review.hidden,true);assert.equal(ids.count.textContent,"0 / 4");
  await ids.capture.click();ids.keep.click();assert.equal(ids.count.textContent,"1 / 4");assert(!ids.export.disabled);
  ids.export.click();assert(downloads.includes("frameflow-collage.png"));
  const tools=ids.gallery.children[0].children[2];tools.children[0].click();assert(downloads.includes("frameflow-1.png"));
  tools.children[1].click();assert.equal(ids.count.textContent,"0 / 4");assert(ids.export.disabled);
  for(let i=0;i<4;i++){await ids.capture.click();ids.keep.click();}
  assert.equal(ids.count.textContent,"4 / 4");assert(ids.capture.disabled);
  ids.reset.click();assert.equal(ids.count.textContent,"0 / 4");assert(!ids.capture.disabled);
  console.log("PASS mocked UI flow: initial state, permission denial, image import, capture, review, retake, save, export, remove, capacity, reset");
})().catch(err=>{console.error(err);process.exit(1);});
