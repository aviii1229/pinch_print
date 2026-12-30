"use strict";

// Pure geometry and gesture helpers, shared by the studio and its tests.
const FrameMath = (() => {
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const distance = (a,b,aspect=1) => Math.hypot((a.x-b.x)*aspect,a.y-b.y);
  function pinchScore(points, aspect=1) {
    return distance(points[4],points[8],aspect)/Math.max(.001,distance(points[0],points[9],aspect));
  }
  function clenched(points,aspect=1) {
    return [8,12,16,20].filter(i=>distance(points[i],points[0],aspect)<distance(points[i-2],points[0],aspect)*1.03).length>=3;
  }
  function openPalm(points,aspect=1) {
    return [8,12,16,20].every(i=>distance(points[i],points[0],aspect)>distance(points[i-2],points[0],aspect)*1.2);
  }
  function cropBox(a,b,width,height,ratio=0) {
    let x=clamp(Math.min(a.x,b.x),0,width), y=clamp(Math.min(a.y,b.y),0,height);
    let w=clamp(Math.max(a.x,b.x),0,width)-x, h=clamp(Math.max(a.y,b.y),0,height)-y;
    if(ratio>0 && w>0 && h>0){
      if(w/h>ratio){const next=h*ratio;x+=(w-next)/2;w=next;}
      else{const next=w/ratio;y+=(h-next)/2;h=next;}
    }
    return {x,y,w,h};
  }
  function centerCrop(width,height,ratio=0) {
    return cropBox({x:0,y:0},{x:width,y:height},width,height,ratio);
  }
  function stable(a,b,tolerance) {
    return Math.hypot(a.x-b.x,a.y-b.y,a.w-b.w,a.h-b.h)<=tolerance;
  }
  function collageGeometry(count,layout,cell=480,gap=18,pad=32,titleHeight=0) {
    if(!Number.isInteger(count)||count<1||count>4) throw new RangeError("Expected 1–4 photos");
    const cols=layout==="row"?count:layout==="strip"?1:Math.min(count,2);
    const rows=Math.ceil(count/cols);
    const width=cols*cell+(cols-1)*gap+2*pad;
    const height=rows*cell+(rows-1)*gap+2*pad+titleHeight;
    const positions=Array.from({length:count},(_,i)=>{
      const row=Math.floor(i/cols),col=i%cols;
      const inRow=Math.min(cols,count-row*cols);
      return {x:pad+col*(cell+gap)+(cols-inRow)*(cell+gap)/2,y:pad+titleHeight+row*(cell+gap),w:cell,h:cell};
    });
    return {width,height,positions};
  }
  return {clamp,distance,pinchScore,clenched,openPalm,cropBox,centerCrop,stable,collageGeometry};
})();
if(typeof module!=="undefined" && module.exports) module.exports=FrameMath;

if(typeof document!=="undefined") (() => {
  const $=id=>document.getElementById(id);
  const view=$("view"), ctx=view.getContext("2d"), video=$("video");
  const clean=document.createElement("canvas"), cleanCtx=clean.getContext("2d");
  const MAX_PHOTOS=4, HOLD_MS=1250, FIST_MS=320;
  const filters={natural:"none",warm:"sepia(0.24) saturate(1.2) contrast(1.03)",mono:"grayscale(1) contrast(1.18)",cool:"saturate(0.78) hue-rotate(15deg) contrast(1.06)"};
  const palettes={paper:{bg:"#f9f5ed",text:"#253048"},ink:{bg:"#162136",text:"#fff"},mint:{bg:"#d5f2e9",text:"#15443c"}};
  const state={source:null,stream:null,image:null,mode:"gesture",ratio:"free",look:"natural",delay:3,grid:true,phase:"idle",box:null,anchor:null,hold:0,hands:[],fistArmed:false,fistSince:0,reviewGesture:null,reviewStarted:0,photos:[],pending:null,mediaToken:0,shotToken:0,model:null,modelStatus:"off",modelBusy:false,modelLast:0,exporting:false,opening:false};
  let frameId=0, modelScript=null;
  function status(message,active=false,progress=0){
    $("status").textContent=message;
    $("statusLight").classList.toggle("active",active);
    $("progress").style.width=FrameMath.clamp(progress,0,100)+"%";
  }
  function working(){return ["countdown","review"].includes(state.phase);}
  function updateUI(){
    const hasSource=!!state.source;
    $("emptyView").hidden=hasSource;
    $("liveTag").hidden=!hasSource;
    $("liveText").textContent=state.source==="image"?"PHOTO":"LIVE";
    $("cameraToggle").textContent=state.stream?"Stop camera":"Enable camera";
    $("cameraToggle").disabled=state.opening;
    $("start").disabled=state.opening;
    $("capture").disabled=!hasSource||working()||state.photos.length>=MAX_PHOTOS||(state.mode==="gesture"&&state.phase!=="locked");
    $("cancelFrame").disabled=!hasSource||state.phase==="review";
    $("reviewActions").hidden=state.phase!=="review";
    $("captureActions").hidden=state.phase==="review";
    $("review").hidden=state.phase!=="review";
    $("keep").disabled=state.photos.length>=MAX_PHOTOS;
    $("export").disabled=state.photos.length===0||state.exporting;
    $("gestureGuide").hidden=state.mode!=="gesture";
    $("count").textContent=state.photos.length+" / "+MAX_PHOTOS;
    $("hands").textContent=state.source==="camera"?state.hands.filter(Boolean).length+" hands":"—";
    $("sourceStatus").textContent=state.opening?"Requesting camera…":state.source==="image"?"Imported photo":state.source==="camera"?(state.modelStatus==="ready"?"Camera + hand tracking ready":state.modelStatus==="loading"?"Camera on · loading hand tracking":state.modelStatus==="error"?"Camera on · manual mode available":"Camera on"):"Camera is off";
    ["mode","ratio","delay"].forEach(id=>$(id).querySelectorAll("button").forEach(b=>b.disabled=working()||(id==="mode"&&b.dataset.value==="gesture"&&(state.source==="image"||state.modelStatus==="error"))));
  }
  function readyMessage(){
    if(!state.source) status("Enable your camera to get started");
    else if(state.photos.length>=MAX_PHOTOS) status("Collection full. Remove a photo or start a new session.",true,100);
    else if(state.mode==="manual") status("Compose your photo and press Capture.",true);
    else if(state.modelStatus==="loading") status("Loading hand tracking… you can switch to Manual.");
    else status("Pinch with both hands to select your frame.",true);
  }
  function resetFrame(){
    state.shotToken++;
    state.phase="idle";state.box=null;state.anchor=null;state.hold=0;state.fistArmed=false;state.fistSince=0;state.reviewGesture=null;state.reviewStarted=0;state.pending=null;
    $("timer").hidden=true;$("review").hidden=true;$("reviewImage").removeAttribute("src");
    readyMessage();updateUI();
  }
  function setMode(mode){
    state.mode=mode;
    $("mode").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.value===mode)));
    resetFrame();
  }
  function sizeSource(w,h){
    const scale=Math.min(1,1280/Math.max(w,h));
    view.width=clean.width=Math.max(1,Math.round(w*scale));
    view.height=clean.height=Math.max(1,Math.round(h*scale));
  }
  function stopSource(){
    state.mediaToken++;
    if(state.stream)state.stream.getTracks().forEach(t=>t.stop());
    video.srcObject=null;
    state.stream=null;state.image=null;state.source=null;state.hands=[];state.opening=false;
    cleanCtx.clearRect(0,0,clean.width,clean.height);ctx.clearRect(0,0,view.width,view.height);
    resetFrame();
  }
  async function openCamera(){
    if(state.opening)return;
    stopSource();
    const token=++state.mediaToken;state.opening=true;updateUI();
    status("Waiting for camera permission…");
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error("Camera requires HTTPS or localhost.");
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:"user",width:{ideal:1280},height:{ideal:720}}});
      if(token!==state.mediaToken){stream.getTracks().forEach(t=>t.stop());return;}
      state.stream=stream;video.srcObject=stream;
      await video.play();
      if(token!==state.mediaToken)return;
      sizeSource(video.videoWidth||960,video.videoHeight||720);
      state.source="camera";state.opening=false;state.hands=[];
      stream.getVideoTracks().forEach(track=>track.addEventListener("ended",()=>{if(state.stream===stream){stopSource();status("Camera disconnected. Re-enable it or open a photo.");}}));
      resetFrame();
      startModel();
    }catch(err){
      if(token!==state.mediaToken)return;
      stopSource();
      status(err.name==="NotAllowedError"?"Camera permission denied. Allow it or open a photo.":err.name==="NotFoundError"?"No camera found. Open a photo instead.":"Camera unavailable. Use HTTPS/localhost or open a photo.");
      console.warn("Camera:",err);
    }
  }
  function loadHandsScript(){
    if(window.Hands)return Promise.resolve();
    if(modelScript)return modelScript;
    modelScript=new Promise((resolve,reject)=>{
      const script=document.createElement("script");
      const timeout=setTimeout(()=>{script.remove();reject(new Error("Model script timed out"));},15000);
      script.src="https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/hands.js";
      script.crossOrigin="anonymous";
      script.onload=()=>{clearTimeout(timeout);window.Hands?resolve():reject(new Error("Model missing"));};
      script.onerror=()=>{clearTimeout(timeout);script.remove();reject(new Error("Could not load model"));};
      document.head.appendChild(script);
    }).catch(err=>{modelScript=null;throw err;});
    return modelScript;
  }
  async function startModel(){
    if(state.modelStatus==="ready"||state.modelStatus==="loading")return;
    state.modelStatus="loading";updateUI();if(state.mode==="gesture")readyMessage();
    try{
      await loadHandsScript();
      const model=new window.Hands({locateFile:file=>"https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/"+file});
      model.setOptions({maxNumHands:2,modelComplexity:1,minDetectionConfidence:.7,minTrackingConfidence:.65});
      model.onResults(results=>{if(state.source==="camera")handleHands(results.multiHandLandmarks||[]);});
      state.model=model;
      // Initialization is performed by the first send if not exposed by the model.
      if(typeof model.initialize==="function")await model.initialize();
      state.modelStatus="ready";updateUI();if(!working())readyMessage();
    }catch(err){modelFailed(err);}
  }
  function modelFailed(err){
    console.warn("Hand tracking:",err);
    state.modelStatus="error";state.model=null;state.hands=[];
    if(state.source==="camera"){
      if(working()){state.mode="manual";$("mode").querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.value==="manual")));updateUI();}
      else{setMode("manual");status("Hand tracking unavailable. Manual capture is ready.",true);}
    }else updateUI();
  }
  function handleHands(raw){
    const aspect=view.width/view.height, prev=state.hands;
    const available=raw.map((lm,index)=>({lm,index}));
    const next=[null,null];
    for(let slot=0;slot<2;slot++){
      if(!prev[slot]||!available.length)continue;
      let best=0;
      for(let i=1;i<available.length;i++)if(FrameMath.distance(available[i].lm[0],prev[slot].wrist,aspect)<FrameMath.distance(available[best].lm[0],prev[slot].wrist,aspect))best=i;
      if(FrameMath.distance(available[best].lm[0],prev[slot].wrist,aspect)<.40)next[slot]=hand(available.splice(best,1)[0].lm,prev[slot]);
    }
    available.forEach(({lm})=>{const i=next.indexOf(null);if(i>=0)next[i]=hand(lm,null);});
    state.hands=next;
    $("hands").textContent=next.filter(Boolean).length+" hands";
    if(state.mode!=="gesture"||state.photos.length>=MAX_PHOTOS)return;
    const now=performance.now(), hands=next.filter(h=>h&&h.frames>=3);
    if(state.phase==="review"){
      if(now-state.reviewStarted<700)return;
      const action=hands.length===1?(hands[0].palm&&!hands[0].pinch?"keep":hands[0].pinch?"retake":null):null;
      if(!action){state.reviewGesture=null;status("Hold one open palm to add, or pinch one hand to retake.",true);return;}
      if(state.reviewGesture?.action!==action)state.reviewGesture={action,start:now};
      const held=now-state.reviewGesture.start;
      status(action==="keep"?"Hold palm to add photo…":"Hold pinch to retake…",true,held/1100*100);
      if(held>=1100){if(action==="keep")keepPhoto();else resetFrame();}
      return;
    }
    if(working())return;
    if(state.phase==="locked"){
      if(hands.some(h=>!h.fist&&!h.pinch))state.fistArmed=true;
      if(state.fistArmed&&hands.some(h=>h.fist)){
        if(!state.fistSince)state.fistSince=now;
        if(now-state.fistSince>=FIST_MS)capture();
      }else state.fistSince=0;
      return;
    }
    const pinches=hands.filter(h=>h.pinch);
    if(pinches.length!==2){state.phase="idle";state.box=null;state.anchor=null;state.hold=0;readyMessage();return;}
    const b=FrameMath.cropBox(pinches[0].point,pinches[1].point,view.width,view.height,Number(state.ratio)||0);
    state.box=b;state.phase="framing";
    if(b.w<view.width*.12||b.h<view.height*.12){state.anchor=null;status("Move your hands farther apart.",true);return;}
    if(!state.anchor||!FrameMath.stable(b,state.anchor.box,Math.min(view.width,view.height)*.055))state.anchor={box:b,time:now};
    state.hold=now-state.anchor.time;
    if(state.hold>=HOLD_MS){
      state.phase="locked";state.box={...b};state.fistArmed=false;state.fistSince=0;
      status("Frame locked. Open your hand, then make a fist.",true,100);updateUI();
    }else status("Hold steady to lock the frame…",true,state.hold/HOLD_MS*100);
    function hand(lm,old){
      const score=FrameMath.pinchScore(lm,aspect);
      const point={x:(1-(lm[4].x+lm[8].x)/2)*view.width,y:(lm[4].y+lm[8].y)/2*view.height};
      if(old){point.x=old.point.x*.48+point.x*.52;point.y=old.point.y*.48+point.y*.52;}
      return {wrist:lm[0],point,frames:(old?.frames||0)+1,pinch:score<(old?.pinch ? .59:.39),fist:FrameMath.clenched(lm,aspect),palm:FrameMath.openPalm(lm,aspect)};
    }
  }
  function importPhoto(file){
    if(!file||!file.type.startsWith("image/")){status("Choose an image file.");return;}
    stopSource();
    const url=URL.createObjectURL(file), img=new Image(), token=++state.mediaToken;
    status("Opening photo…");
    img.onload=()=>{
      URL.revokeObjectURL(url);
      if(token!==state.mediaToken)return;
      stopSource();sizeSource(img.naturalWidth,img.naturalHeight);state.image=img;state.source="image";setMode("manual");
    };
    img.onerror=()=>{URL.revokeObjectURL(url);if(token===state.mediaToken){updateUI();status("This image could not be opened.");}};
    img.src=url;
  }
  function activeBox(){return state.mode==="gesture"?state.box:FrameMath.centerCrop(view.width,view.height,Number(state.ratio)||0);}
  function draw(){
    if(state.source==="camera"&&video.readyState>=2){
      cleanCtx.setTransform(-1,0,0,1,clean.width,0);cleanCtx.drawImage(video,0,0,clean.width,clean.height);cleanCtx.setTransform(1,0,0,1,0,0);
      const now=performance.now();
      if(state.mode==="gesture"&&state.modelStatus==="ready"&&!state.modelBusy&&now-state.modelLast>=66){
        state.modelBusy=true;state.modelLast=now;
        Promise.resolve().then(()=>state.model.send({image:video})).catch(modelFailed).finally(()=>state.modelBusy=false);
      }
    }else if(state.source==="image"&&state.image){cleanCtx.drawImage(state.image,0,0,clean.width,clean.height);}
    if(state.source){
      ctx.filter=filters[state.look];ctx.drawImage(clean,0,0);ctx.filter="none";
      const b=activeBox();
      if(b&&b.w>0&&b.h>0){
        ctx.save();ctx.fillStyle="#0c153660";ctx.beginPath();ctx.rect(0,0,view.width,view.height);ctx.rect(b.x,b.y,b.w,b.h);ctx.fill("evenodd");
        ctx.strokeStyle=state.phase==="locked"?"#59efbc":"#a6c0ff";ctx.lineWidth=Math.max(2,view.width*.003);ctx.strokeRect(b.x,b.y,b.w,b.h);
        if(state.grid){ctx.strokeStyle="#ffffff82";ctx.lineWidth=1;ctx.beginPath();for(let i=1;i<=2;i++){ctx.moveTo(b.x+b.w*i/3,b.y);ctx.lineTo(b.x+b.w*i/3,b.y+b.h);ctx.moveTo(b.x,b.y+b.h*i/3);ctx.lineTo(b.x+b.w,b.y+b.h*i/3);}ctx.stroke();}
        ctx.restore();
      }
      if(state.mode==="gesture"&&!working())state.hands.filter(Boolean).forEach(h=>{ctx.beginPath();ctx.arc(h.point.x,h.point.y,Math.max(5,view.width*.008),0,Math.PI*2);ctx.fillStyle=h.pinch?"#59efbc":"#a6c0ff";ctx.fill();});
    }
    frameId=requestAnimationFrame(draw);
  }
  async function capture(){
    if($("capture").disabled)return;
    const b=activeBox();
    if(!b||b.w<2||b.h<2)return;
    const crop={...b}, token=++state.shotToken;
    state.phase="countdown";updateUI();
    for(let n=state.delay;n>0;n--){
      if(token!==state.shotToken)return;
      $("timer").hidden=false;$("timer").textContent=n;status("Get ready…",true,100);
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
    if(token!==state.shotToken||!state.source)return;
    $("timer").hidden=true;
    const shot=document.createElement("canvas");
    shot.width=Math.max(1,Math.round(crop.w));shot.height=Math.max(1,Math.round(crop.h));
    shot.getContext("2d").drawImage(clean,crop.x,crop.y,crop.w,crop.h,0,0,shot.width,shot.height);
    state.pending=shot;state.phase="review";state.reviewStarted=performance.now();state.reviewGesture=null;renderReview();status(state.mode==="gesture"?"Hold one open palm to add, or pinch one hand to retake.":"Review your photo. Add it or retake it.",true);updateUI();
  }
  function filteredCanvas(source,look){
    const result=document.createElement("canvas");result.width=source.width;result.height=source.height;
    const c=result.getContext("2d");c.filter=filters[look];c.drawImage(source,0,0);c.filter="none";return result;
  }
  function renderReview(){if(state.pending)$("reviewImage").src=filteredCanvas(state.pending,state.look).toDataURL("image/png");}
  function keepPhoto(){
    if(!state.pending||state.phase!=="review"||state.photos.length>=MAX_PHOTOS)return;
    state.photos.push(filteredCanvas(state.pending,state.look));renderGallery();resetFrame();
  }
  function download(canvas,name){const link=document.createElement("a");link.href=canvas.toDataURL("image/png");link.download=name;document.body.appendChild(link);link.click();link.remove();}
  function renderGallery(){
    $("gallery").replaceChildren();
    for(let i=0;i<MAX_PHOTOS;i++){
      const card=document.createElement("div");card.className="shot "+(state.photos[i]?"filled":"empty");
      if(state.photos[i]){
        const image=document.createElement("img");image.src=state.photos[i].toDataURL("image/png");image.alt="Photo "+(i+1);card.append(image);
        const index=document.createElement("span");index.className="shot-index";index.textContent="PHOTO "+(i+1);card.append(index);
        const tools=document.createElement("div");tools.className="shot-tools";
        const save=document.createElement("button");save.textContent="Save";save.setAttribute("aria-label","Download photo "+(i+1));save.onclick=()=>download(state.photos[i],"frameflow-"+(i+1)+".png");
        const remove=document.createElement("button");remove.textContent="Remove";remove.setAttribute("aria-label","Remove photo "+(i+1));remove.onclick=()=>{state.photos.splice(i,1);renderGallery();if(!working())resetFrame();else updateUI();};
        tools.append(save,remove);card.append(tools);
      }else{
        const plus=document.createElement("strong");plus.textContent="+";
        const label=document.createElement("span");label.textContent="Photo "+(i+1);card.append(plus,label);
      }
      $("gallery").append(card);
    }
    updateUI();
  }
  function exportCollection(){
    if(!state.photos.length||state.exporting)return;
    const title=$("caption").value.trim(), theme=palettes[$("backdrop").value];
    const g=FrameMath.collageGeometry(state.photos.length,$("layout").value,480,18,32,title?66:0);
    const out=document.createElement("canvas");out.width=g.width;out.height=g.height;
    const c=out.getContext("2d");c.fillStyle=theme.bg;c.fillRect(0,0,g.width,g.height);
    if(title){c.fillStyle=theme.text;c.font="bold 32px system-ui, sans-serif";c.textAlign="center";c.textBaseline="middle";c.fillText(title,g.width/2,53,g.width-64);}
    state.photos.forEach((photo,i)=>{
      const r=g.positions[i], scale=Math.min(r.w/photo.width,r.h/photo.height), w=photo.width*scale,h=photo.height*scale;
      c.fillStyle=theme.bg;c.fillRect(r.x,r.y,r.w,r.h);
      c.drawImage(photo,r.x+(r.w-w)/2,r.y+(r.h-h)/2,w,h);
    });
    download(out,"frameflow-collage.png");
  }
  function bindSegment(id,change){
    $(id).querySelectorAll("button").forEach(button=>button.addEventListener("click",()=>{
      if(button.disabled)return;
      $(id).querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",String(b===button)));
      change(button.dataset.value);
    }));
  }
  bindSegment("mode",setMode);
  bindSegment("ratio",value=>{state.ratio=value;resetFrame();});
  bindSegment("delay",value=>{state.delay=Number(value);});
  bindSegment("look",value=>{state.look=value;if(state.phase==="review")renderReview();});
  $("grid").addEventListener("click",()=>{state.grid=!state.grid;$("grid").textContent=state.grid?"Grid on":"Grid off";$("grid").setAttribute("aria-pressed",String(state.grid));});
  $("start").addEventListener("click",openCamera);
  $("cameraToggle").addEventListener("click",()=>state.stream?stopSource():openCamera());
  $("upload").addEventListener("change",event=>{if(event.target.files[0])importPhoto(event.target.files[0]);event.target.value="";});
  $("capture").addEventListener("click",capture);
  $("cancelFrame").addEventListener("click",resetFrame);
  $("retake").addEventListener("click",resetFrame);
  $("keep").addEventListener("click",keepPhoto);
  $("export").addEventListener("click",exportCollection);
  $("reset").addEventListener("click",()=>{if(state.photos.length&&!window.confirm("Start a new session and discard the current photos?"))return;state.photos=[];renderGallery();resetFrame();});
  document.addEventListener("keydown",event=>{
    if(event.target.closest("input,select,textarea,button")||event.repeat)return;
    if(event.code==="Space"){event.preventDefault();capture();}
    if(event.key==="Escape")resetFrame();
  });
  window.addEventListener("pagehide",()=>{if(state.stream)state.stream.getTracks().forEach(t=>t.stop());cancelAnimationFrame(frameId);});
  renderGallery();resetFrame();frameId=requestAnimationFrame(draw);
})();
