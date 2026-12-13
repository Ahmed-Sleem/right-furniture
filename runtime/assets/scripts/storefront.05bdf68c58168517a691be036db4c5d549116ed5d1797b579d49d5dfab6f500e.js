
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],fmt=n=>"LE\u00a0"+n.toLocaleString("en-US");
let T=window.THREE,threePromise=null;
function ensureThree(){if(window.THREE){T=window.THREE;return Promise.resolve(T)}return threePromise||(threePromise=new Promise((res,rej)=>{const existing=document.querySelector('script[data-rf-three="1"]');if(existing){existing.addEventListener("load",()=>{T=window.THREE;T?res(T):rej(new Error("THREE unavailable"))},{once:true});existing.addEventListener("error",()=>{threePromise=null;rej(new Error("Failed to load 3D engine"))},{once:true});return}const s=document.createElement("script");s.src="assets/vendor/three-bundle.js";s.async=true;s.dataset.rfThree="1";s.onload=()=>{T=window.THREE;T?res(T):rej(new Error("THREE unavailable"))};s.onerror=()=>{threePromise=null;s.remove();rej(new Error("Failed to load 3D engine"))};document.head.appendChild(s)}))}
const POSTER=Object.fromEntries(Object.entries(window.RF_PRODUCT_GALLERIES||{}).map(([id,g])=>[id,g.hero]));
const MODELS=new Set(Object.keys(window.RF_MODEL_ASSETS||{}));
const ITEMS=window.RF_PRODUCT_CATALOG.map(x=>{x.v=x.v||[{id:"standard",l:"Standard",p:x.p,z:x.z,sx:1}];x.v.forEach(v=>{v.id=v.id||v.l.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")});x.p=Math.min(...x.v.map(v=>v.p));x.z=x.z||x.v[0].z;return x});
const IX=Object.fromEntries(ITEMS.map((x,i)=>[x.id,i]));
const POSE={"right-sofa":{"ay":-0.38,"hs":1.22},"flick":{"ay":-0.42,"hs":0.7},"right-bed":{"ay":-0.36,"hs":1.1},"couchy":{"ay":-0.36,"hs":1.08},"ety":{"ay":-0.42,"hs":1.22},"drobe-3":{"ay":-0.42,"hs":0.72},"tri":{"ay":-0.38,"hs":0.74}};ITEMS.forEach(x=>Object.assign(x,POSE[x.id]||{}));
let WEBP_OK=false;(()=>{try{const c=document.createElement("canvas");c.width=c.height=1;WEBP_OK=c.toDataURL("image/webp").indexOf("data:image/webp")===0}catch(e){}})();
/* One browser-selected PDP candidate: avoids costly low→mid→full sequential downloads and visual swaps. */
function productImageProgression(image){return image&&image.webp?[image.pdp480Webp,image.pdp800Webp,image.webp].filter((src,index,all)=>src&&all.indexOf(src)===index):[]}

/* splash */
function sp(p){p=Math.round(p);const f=$("#spf"),t=$("#spp");if(f)f.style.width=p+"%";if(t)t.textContent="Preparing the collection · "+p+"%"}
let spDone=0;function hideSplash(fast){if(spDone)return;spDone=1;const s=$("#splash");if(fast){document.body.classList.remove("ld");if(s)s.remove();return}sp(100);setTimeout(()=>{if(s)s.classList.add("out");document.body.classList.remove("ld");setTimeout(()=>{if(s)s.remove()},620)},80)}
if(location.hash==="#checkout")hideSplash(1);else{sp(16);document.body.classList.add("ld")}
/* Shared on-demand product model cache: single canonical source for Hero slideshow, Product 3D stage, and AR. */
const MC={},MP={},ML={};let SHT=null;
function shTex(){if(SHT)return SHT;const c=document.createElement("canvas");c.width=c.height=256;const x=c.getContext("2d"),g=x.createRadialGradient(128,128,0,128,128,112);g.addColorStop(0,"rgba(24,16,5,.42)");g.addColorStop(.38,"rgba(24,16,5,.25)");g.addColorStop(.72,"rgba(24,16,5,.07)");g.addColorStop(1,"rgba(24,16,5,0)");x.clearRect(0,0,256,256);x.fillStyle=g;x.fillRect(0,0,256,256);SHT=new T.CanvasTexture(c);SHT.encoding=T.sRGBEncoding;return SHT}
function defaultVariantIndex(p){return!p||!p.v||p.v.length<=1?0:p.id==="couchy"||p.id==="drobe-3"?0:p.v.length-1}
function modelUrl(u){if(!u)return"";const h=typeof window!=="undefined"&&window.RF_MODEL_HASHES&&window.RF_MODEL_HASHES[u];return h&&u.indexOf("?")<0?u+"?v="+h:u}
function modelVariant(id,vi){const p=window.RF_MODEL_ASSETS&&window.RF_MODEL_ASSETS[id];if(!p||!Array.isArray(p.variants)||!p.variants.length)return null;const prod=ITEMS[IX[id]],idx=vi==null&&prod?(prod.v&&prod.v.length>1&&prod.id!=="couchy"&&prod.id!=="drobe-3"?prod.v.length-1:0):vi,catVar=prod&&prod.v&&prod.v[idx];return(catVar&&p.variants.find(v=>v.id===catVar.id))||p.variants[idx]||p.variants.find(v=>v.id===p.default_variant)||p.variants[0]}
function variantScaleX(p,vi,files){const v=p&&p.v&&p.v[vi];if(!v)return 1;return files&&files.id===v.id?1:(v.sx||1)}
function getModel(id,modelFile,onProgress){if(!T||!T.GLTFLoader||!MODELS.has(id))return Promise.reject(new Error("3D model unavailable"));const asset=modelFile||(modelVariant(id)?.glb);if(!asset)return Promise.reject(new Error("No model file mapped for "+id));const fetchUrl=modelUrl(asset);if(onProgress){if(MP[fetchUrl]===100)onProgress(100);else{(ML[fetchUrl]||(ML[fetchUrl]=[])).push(onProgress);onProgress(MP[fetchUrl]||14)}}return MC[fetchUrl]||(MC[fetchUrl]=new Promise((res,rej)=>{MP[fetchUrl]=14;try{new T.GLTFLoader().load(fetchUrl,g=>{const o=g.scene;o.traverse(n=>{if(!n.isMesh)return;[].concat(n.material).forEach(m=>{if(!m)return;if("roughness"in m)m.roughness=Math.max(m.roughness||0,.62);if("envMapIntensity"in m)m.envMapIntensity=.7;if(m.map){m.map.anisotropy=4;m.map.needsUpdate=true}m.needsUpdate=true})});const b=new T.Box3().setFromObject(o),c=b.getCenter(new T.Vector3()),s=b.getSize(new T.Vector3());o.position.sub(c);const m=new T.Group();m.add(o);const sh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:shTex(),transparent:true,depthWrite:false,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2}));sh.rotation.x=-Math.PI/2;sh.position.y=-s.y/2+.002;sh.scale.set(s.x*1.55,s.z*1.55,1);sh.renderOrder=-1;sh.name="blob";m.add(sh);m.userData.k=2.6/Math.max(s.x,s.y,s.z);m.userData.hh=s.y/2;m.userData.sz=s;MP[fetchUrl]=100;(ML[fetchUrl]||[]).forEach(fn=>fn(100));delete ML[fetchUrl];res(m)},x=>{const p=x&&x.total?Math.min(96,Math.max(16,Math.round(x.loaded/x.total*96))):Math.min(90,(MP[fetchUrl]||16)+12);MP[fetchUrl]=p;(ML[fetchUrl]||[]).forEach(fn=>fn(p))},e=>{delete MC[fetchUrl];delete MP[fetchUrl];delete ML[fetchUrl];rej(e)})}catch(e){delete MC[fetchUrl];delete MP[fetchUrl];delete ML[fetchUrl];rej(e)}}))}
/* 3D viewer: wide-frustum PCF soft shadows & zero-edge contact shadow for artifact-free 60fps transitions */
class V{constructor(cv,k,rs){this.cv=cv;this.k=k||1;this.rs=rs;const mob=innerWidth<860,r=this.r=new T.WebGLRenderer({canvas:cv,alpha:true,antialias:!mob||(devicePixelRatio||1)<1.6,powerPreference:"high-performance"});r.outputEncoding=T.sRGBEncoding;r.toneMapping=T.ACESFilmicToneMapping;r.toneMappingExposure=1.02;r.setClearColor(0,0);if(rs){r.shadowMap.enabled=true;r.shadowMap.type=T.PCFSoftShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true}
const pm=new T.PMREMGenerator(r);this.sc=new T.Scene();this.sc.environment=pm.fromScene(new T.RoomEnvironment(),.025).texture;pm.dispose();const dl=new T.DirectionalLight(0xfff0d8,1.1);dl.position.set(-4,6,5);this.sc.add(dl);const rl=new T.DirectionalLight(0xffe2b8,.7);rl.position.set(5,3,-5);this.sc.add(rl);this.sc.add(new T.HemisphereLight(0xfff6e8,0x8a7a62,.35));
if(rs){const sl=new T.DirectionalLight(0xfff0d8,.28);sl.position.set(-4,9.5,3.5);sl.castShadow=true;sl.shadow.mapSize.set(1024,1024);const c=sl.shadow.camera;c.left=c.bottom=-18;c.right=c.top=18;c.near=.5;c.far=34;sl.shadow.radius=4;sl.shadow.bias=-.0005;sl.shadow.normalBias=.02;this.sc.add(sl);
const gr=this.gr=new T.Mesh(new T.PlaneGeometry(400,400),new T.ShadowMaterial({color:0x120c04,opacity:.26,depthWrite:false}));gr.rotation.x=-Math.PI/2;gr.receiveShadow=true;this.sc.add(gr)}
this.cam=new T.PerspectiveCamera(30,1,.1,100);this.cur=this.out=null;this.tt=1;this.dir=1;this.yaw=0;this.vy=0;this.pit=0;this.el=.38;this.drag=0;this.on=1;this.vis=1;this.sx=1;this.shx=0;this.shy=0;this.floor=null;this.sweep=1;this.rest=0;this.idle=0;this.look=0;this.dirty=1;
this.fit();this.ro=new ResizeObserver(()=>{this.dirty=1;this.fit()});this.ro.observe(cv.parentElement);this.io=new IntersectionObserver(e=>this.vis=e[0].isIntersecting);this.io.observe(cv);
cv.style.cursor="grab";cv.addEventListener("pointerdown",e=>{this.drag=1;this.idle=0;this.dirty=1;this.lx=e.clientX;this.ly=e.clientY;cv.setPointerCapture(e.pointerId);cv.style.cursor="grabbing";this.onI&&this.onI()});
cv.addEventListener("pointermove",e=>{if(!this.drag)return;const dx=e.clientX-this.lx,dy=e.clientY-this.ly;this.lx=e.clientX;this.ly=e.clientY;this.vy=dx*.012;this.yaw+=this.vy;this.pit=Math.max(-.22,Math.min(.3,this.pit+dy*.004));this.dirty=1});
const up=()=>{this.drag=0;this.idle=0;cv.style.cursor="grab"};cv.addEventListener("pointerup",up);cv.addEventListener("pointercancel",up);this.lp=this.lp.bind(this);requestAnimationFrame(this.lp)}
fit(){const p=this.cv.parentElement,w=p.clientWidth,h=p.clientHeight;if(!w||!h)return;const maxPr=innerWidth<860?1.25:(this.pr||1.5);this.r.setPixelRatio(Math.min(devicePixelRatio||1,maxPr));this.r.setSize(w,h,false);const a=w/h;this.cam.aspect=a;this.D=Math.max(9/this.k,6.4/a);if(this.cfg)this.cfg(this);
if(this.shx||this.shy)this.cam.setViewOffset(w,h,-w*this.shx,-h*this.shy,w,h);else this.cam.clearViewOffset();this.place();this.cam.updateProjectionMatrix();this.dirty=1}
place(){const e=this.el+this.pit,D=this.D||8,l=this.look||0;this.cam.position.set(0,l+Math.sin(e)*D,Math.cos(e)*D);this.cam.lookAt(0,l,0)}
async show(id,dir,sx,o){o=o||{};try{const m=(await getModel(id,o.modelFile,o.onProgress)).clone(),g=new T.Group();g.add(m);const bVal=m.userData.k*(o.hs||1);if(this.autoFloor){this.floor=-m.userData.hh*bVal;this.look=0}if(this.rs){this.gr.position.y=this.floor||0;m.traverse(n=>{if(n.name=="blob"){n.material=n.material.clone();n.material.opacity=.36}else if(n.isMesh)n.castShadow=true});this.r.shadowMap.needsUpdate=true}g.userData={b:bVal,hh:m.userData.hh,sz:m.userData.sz,ay:o.ay||0,t:0};this.sx=sx||1;if(this.out)this.sc.remove(this.out);this.out=this.cur;this.cur=g;this.sc.add(g);this.dir=dir||0;this.tt=dir?0:1;this.dirty=1;if(!dir&&this.out){this.sc.remove(this.out);this.out=null}if(!dir){this.fit();this.pose(this.cur,0,1,this.yaw);this.r.render(this.sc,this.cam)}return true}catch(e){return false}}
exitDistance(g){const c=this.cam,v=c.view||{},depth=Math.hypot(c.position.x,c.position.y-(this.look||0),c.position.z),half=Math.tan(c.fov*Math.PI/360)*depth*c.aspect,offset=v.enabled&&v.fullWidth?v.offsetX/v.fullWidth:0;return (half*(1+2*Math.abs(offset))+(g&&g.userData.b||2.6)*1.8)*1.22}
pose(g,x,f,ry){if(!g)return;const u=g.userData,b=u.b,t=u.t,sw=this.sweep&&t<4?.22*Math.sin(t*.8)*Math.exp(-t*.55):0;g.position.set(x,this.floor==null?0:this.floor+u.hh*b*f,0);g.rotation.set(0,u.ay+sw+ry,0);g.scale.set(b*f*this.sx,b*f,b*f)}
lp(){requestAnimationFrame(this.lp);if(!this.on||!this.vis||document.hidden){this.ln=0;return}const n=performance.now();if(!this.ln)this.ln=n;const el=(n-this.ln)/1000,settling=this.cur&&this.sweep&&this.cur.userData.t<4,resting=this.rest&&this.idle>2.5&&(Math.abs(this.yaw)>.001||Math.abs(this.pit)>.001),moving=this.tt<1||this.drag||Math.abs(this.vy)>.0005;if(!moving&&!settling&&!resting&&!this.dirty){this.idle+=el;this.ln=n;return}if(!moving&&el<.03)return;const dt=Math.min(.05,el);this.ln=n;this.dirty=0;
if(this.tt<1)this.tt=Math.min(1,this.tt+dt/1.55);const t=this.tt,e=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
if(this.cur)this.cur.userData.t+=dt;if(this.out)this.out.userData.t+=dt;
if(!this.drag){this.vy*=.94;this.yaw+=this.vy;this.idle+=dt;if(resting){const k=1-Math.exp(-dt*.65);this.yaw-=Math.round(this.yaw/6.283185)*6.283185;this.yaw-=this.yaw*k;this.pit-=this.pit*k}}
if(this.rs&&(moving||resting))this.r.shadowMap.needsUpdate=true;
this.place();
this.pose(this.cur,(1-e)*this.dir*this.exitDistance(this.cur),.6+.4*e,this.yaw+(1-e)*this.dir*.9);
if(this.out){this.pose(this.out,-e*this.dir*this.exitDistance(this.out),1-.4*e,this.yaw-e*this.dir*.9);if(this.tt>=1){this.sc.remove(this.out);this.out=null}}this.r.render(this.sc,this.cam);this.onR&&this.onR()}
kill(){this.on=0;this.ro.disconnect();this.io.disconnect();try{this.r.dispose();this.r.forceContextLoss()}catch(e){}}}
/* Scoped intro (#intro): supplied Product Cutout Showcase, localized for the storefront. */
(() => {
  const root = document.getElementById("intro");
  if (!root) return;

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const AUTOPLAY_MS = 6500;
  const BACKGROUND = [250, 248, 244];
  const cutouts = [
    { id: "right-sofa", src: "assets/intro/product-cutouts/right-sofa.webp", w: 2258, h: 741, tone: [171, 166, 155], base: { cx: 1110, cy: 695, len: 2030, ang: -1.0 }, desc: "A modular sofa with clean architectural lines and balanced proportions." },
    { id: "flick", src: "assets/intro/product-cutouts/flick.webp", w: 1350, h: 1131, tone: [133, 92, 69], base: { cx: 675, cy: 1048, len: 1030, ang: -1.1 }, desc: "A nostalgic lounge chair with a sturdy beechwood frame and soft linen upholstery." },
    { id: "couchy", src: "assets/intro/product-cutouts/couchy.webp", w: 782, h: 438, tone: [167, 152, 133], base: { cx: 391, cy: 405, len: 690, ang: 0.5 }, desc: "A cushion-shaped sofa with soft geometric lines, deep foam and neatly stitched linen." },
    { id: "ety", src: "assets/intro/product-cutouts/ety.webp", w: 1604, h: 816, tone: [173, 137, 91], base: { cx: 802, cy: 770, len: 1390, ang: 0.35 }, desc: "A dining table and chair set designed to bring functional warmth to the room." },
    { id: "tri", src: "assets/intro/product-cutouts/tri.webp", w: 1283, h: 1276, tone: [95, 93, 86], base: { cx: 642, cy: 1180, len: 960, ang: 0.5 }, desc: "A jumbo lounge chair with room to settle in." },
  ];
  const catalog = Array.isArray(window.RF_PRODUCT_CATALOG) ? window.RF_PRODUCT_CATALOG : [];
  const formatPrice = price => `LE ${Number(price || 0).toLocaleString("en-US")}`;
  const products = cutouts.map(spec => {
    const product = catalog.find(entry => entry.id === spec.id) || {};
    const variantPrices = Array.isArray(product.v) ? product.v.map(variant => variant.p).filter(Number.isFinite) : [];
    const price = Number.isFinite(product.p) ? product.p : Math.min(...variantPrices);
    return { ...spec, name: product.n || spec.id.toUpperCase(), category: product.c || "Furniture", price: formatPrice(price) };
  });
  const productCount = products.length;
  const wordLayer = $(".rf-cutout-words", root);
  const productLayer = $(".rf-cutout-products", root);
  const infoLayer = $(".rf-cutout-info-list", root);
  const thumbnailNav = $(".rf-cutout-thumbnails", root);
  const count = $(".rf-cutout-count", root);
  const progress = $(".rf-cutout-progress i", root);
  const announce = $(".rf-cutout-announcement", root);
  const previous = $(".rf-cutout-previous", root);
  const next = $(".rf-cutout-next", root);
  const measure = document.createElement("span");
  measure.setAttribute("aria-hidden", "true");
  measure.className = "rf-cutout-measure";
  document.body.append(measure);

  const text = value => document.createTextNode(value);
  const create = (tag, className) => { const node = document.createElement(tag); node.className = className; return node; };
  products.forEach((product, index) => {
    const word = create("div", "rf-cutout-word");
    word.setAttribute("aria-hidden", "true");
    const line = create("span", "rf-cutout-letter-line");
    [...product.name].forEach((character, letterIndex) => {
      const letter = create("b", "");
      letter.style.setProperty("--rf-cutout-letter", letterIndex);
      letter.append(text(character === " " ? "\u00a0" : character));
      line.append(letter);
    });
    word.append(line);
    wordLayer.append(word);

    const stage = create("div", "rf-cutout-product");
    const shadow = create("div", "rf-cutout-shadow");
    const shadowPrimary = create("i", "rf-cutout-shadow-primary");
    const shadowContact = create("i", "rf-cutout-shadow-contact");
    shadow.append(shadowPrimary, shadowContact);
    const picture = create("div", "rf-cutout-picture");
    const image = document.createElement("img");
    image.src = product.src;
    image.alt = `${product.name} ${product.category}`;
    image.width = product.w;
    image.height = product.h;
    image.draggable = false;
    picture.append(image);
    stage.append(shadow, picture);
    productLayer.append(stage);

    const info = create("div", "rf-cutout-info");
    const description = document.createElement("p");
    description.textContent = product.desc;
    const footer = create("div", "rf-cutout-info-footer");
    const shop = document.createElement("a");
    shop.className = "rf-cutout-shop";
    shop.href = "#shop";
    shop.dataset.introProduct = product.id;
    shop.append(text("Shop this piece "));
    const arrow = document.createElement("span");
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    shop.append(arrow);
    const price = document.createElement("em");
    price.textContent = product.price;
    footer.append(shop, price);
    // Keep the intro caption editorial: name, description, price, and action — not catalog type/finish metadata.
    info.append(description, footer);
    infoLayer.append(info);

    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-label", `Show ${product.name}`);
    button.setAttribute("aria-current", "false");
    button.dataset.introIndex = String(index);
    const thumb = document.createElement("img");
    thumb.src = product.src;
    thumb.alt = "";
    thumb.width = product.w;
    thumb.height = product.h;
    button.append(thumb);
    thumbnailNav.append(button);
    Object.assign(product, { word, stage, shadow, picture, shadowPrimary, shadowContact, info, button });
  });

  let width = 1, height = 1, current = 0, switchedAt = performance.now();
  let pointerX = 0, pointerY = 0, lightX = 0, lightY = 0, cursorX = 0, cursorY = 0;
  let normalizedX = .5, normalizedY = .5, pointerInside = false, paused = false, onScreen = true, swipeStartX = null;
  let raf = 0;

  const resetProgress = () => {
    if (!progress) return;
    progress.style.animation = "none";
    void progress.offsetWidth;
    progress.style.animation = "";
  };
  const layout = () => {
    width = Math.max(1, root.clientWidth);
    height = Math.max(1, root.clientHeight);
    const portrait = width < height * .9;
    const edgePad = clamp(width * .04, 18, 56);
    // The title/product/shadow group is centered between the header and bottom UI, not the raw viewport edges.
    const stageTop = portrait
      ? Math.max(edgePad + 62, height * .125)
      : Math.max(edgePad + 68, height * .13);
    const bottomReserve = portrait
      ? Math.max(edgePad + 210, height * .28)
      : Math.max(edgePad + 64, height * .13);
    const stageBottom = Math.max(stageTop + 1, height - bottomReserve);
    const verticalBudget = Math.max(1, stageBottom - stageTop);
    const railReserve = portrait ? 0 : clamp(width * .075, 68, 112);
    products.forEach(product => {
      measure.textContent = product.name;
      const wordRatio = Math.max(.1, measure.getBoundingClientRect().width / 100);
      const maximumWidth = portrait ? width * .96 : Math.min(width * .62, Math.max(width * .42, width - railReserve - edgePad * 2));
      const desiredFontSize = Math.min(width * (portrait ? .9 : .82) / wordRatio, portrait ? height * .18 : height * .38);
      const titleSpace = desiredFontSize * .60635;
      const shadowTail = Math.max(0, product.base.cy - product.h + product.base.len * .07);
      const maximumVisualHeight = Math.max(1, verticalBudget - titleSpace);
      const productScale = Math.min(maximumWidth / product.w, maximumVisualHeight / (product.h + shadowTail), portrait ? 1.18 : 1.3);
      product.displayWidth = product.w * productScale;
      product.displayHeight = product.h * productScale;
      product.shadowTail = shadowTail * productScale;
      const maxFontForProduct = Math.max(24, (verticalBudget - product.displayHeight - product.shadowTail) / .60635);
      const fontSize = Math.min(desiredFontSize, maxFontForProduct);
      const capHeight = fontSize * .727;
      const contentHeight = product.displayHeight + product.shadowTail + fontSize * .60635;
      const groupTop = stageTop + fontSize * .2065 + Math.max(0, (verticalBudget - contentHeight) / 2);
      product.focusX = portrait ? width / 2 : width * .52;
      product.wordTop = groupTop + capHeight / 2 - fontSize * .57;
      product.floorY = groupTop + capHeight * .55 + product.displayHeight;
      product.renderedBottom = product.floorY + product.shadowTail;
      product.stageTop = stageTop;
      product.stageBottom = stageBottom;
      product.visualTop = product.wordTop;
      product.word.style.setProperty("--rf-cutout-fs", `${fontSize}px`);
      product.word.style.top = `${product.wordTop}px`;
      Object.assign(product.picture.style, { left: `${product.focusX - product.displayWidth / 2}px`, top: `${product.floorY - product.displayHeight}px`, width: `${product.displayWidth}px`, height: `${product.displayHeight}px` });
      const floorLength = product.base.len * productScale;
      product.shadowCenterX = product.focusX - product.displayWidth / 2 + product.base.cx * productScale;
      product.shadowCenterY = product.floorY - product.displayHeight + product.base.cy * productScale;
      product.shadowWidth = floorLength * 2;
      product.shadowHeight = floorLength * .5;
      Object.assign(product.shadow.style, { left: `${product.shadowCenterX - product.shadowWidth / 2}px`, top: `${product.shadowCenterY - product.shadowHeight / 2}px`, width: `${product.shadowWidth}px`, height: `${product.shadowHeight}px` });
      Object.assign(product.shadowPrimary.style, {width:`${floorLength * 1.08}px`,height:`${Math.max(16, floorLength * .13)}px`});
      Object.assign(product.shadowContact.style, {width:`${floorLength * .88}px`,height:`${Math.max(9, floorLength * .04)}px`});
    });
  };
  const updateUi = ({ announceChange = false } = {}) => {
    const product = products[current];
    count.textContent = `${String(current + 1).padStart(2, "0")} / ${String(productCount).padStart(2, "0")}`;
    if (announce && announceChange) announce.textContent = `${product.name}, ${product.category}, ${current + 1} of ${productCount}`;
    products.forEach((entry, index) => entry.button.setAttribute("aria-current", String(index === current)));
    root.style.setProperty("--cutout-tone", `rgb(${BACKGROUND.map((base, index) => Math.round(base + (product.tone[index] - base) * .14)).join(",")})`);
    resetProgress();
  };
  const enter = product => {
    product.stage.classList.remove("is-leaving");
    void product.stage.offsetWidth;
    product.stage.classList.add("is-active");
    product.word.classList.add("is-prepared");
    void product.word.offsetWidth;
    product.word.classList.remove("is-prepared");
    product.word.classList.add("is-active");
    product.info.classList.add("is-active");
  };
  const go = (requested, options = {}) => {
    const target = (requested + productCount) % productCount;
    if (target === current || !products[target]) return false;
    root.classList.toggle("is-reversing", (target - current + productCount) % productCount > productCount / 2);
    const outgoing = products[current];
    outgoing.stage.classList.remove("is-active");
    outgoing.stage.classList.add("is-leaving");
    outgoing.word.classList.remove("is-active");
    outgoing.info.classList.remove("is-active");
    current = target;
    enter(products[current]);
    switchedAt = performance.now();
    updateUi({ announceChange: !!options.announce });
    return true;
  };
  const paint = now => {
    if (!onScreen || reduced) return;
    const time = now / 1000;
    const targetX = pointerInside ? pointerX : width * (.5 + .38 * Math.sin(time * .22));
    const targetY = pointerInside ? pointerY : height * .08;
    lightX += (targetX - lightX) * .06;
    lightY += (targetY - lightY) * .06;
    cursorX += (pointerX - cursorX) * .12;
    cursorY += (pointerY - cursorY) * .12;
    normalizedX += ((pointerInside ? pointerX / width : .5) - normalizedX) * .05;
    normalizedY += ((pointerInside ? pointerY / height : .5) - normalizedY) * .05;
    const axisX = normalizedX - .5;
    const axisY = normalizedY - .5;
    wordLayer.style.transform = `translate(${axisX * 14}px,${axisY * 6}px)`;
    products.forEach(product => {
      product.picture.style.transform = `translate(${-axisX * 18}px,${-axisY * 8}px)`;
      const offsetX = clamp((product.shadowCenterX - lightX) * .14, -product.displayWidth * .28, product.displayWidth * .28);
      const offsetWeight = Math.abs(offsetX) / product.displayWidth;
      product.shadowPrimary.style.transform = `translate(-50%,-50%) translate(${offsetX * 1.25 - axisX * 18}px,0) rotate(${product.base.ang}deg) scaleX(${1 + offsetWeight * .8})`;
      product.shadowContact.style.transform = `translate(-50%,-50%) translate(${offsetX * .55 - axisX * 18}px,0) rotate(${product.base.ang}deg) scaleX(${1 + offsetWeight * .5})`;
      product.shadow.style.setProperty("--rf-cutout-light-x", `${cursorX - (product.shadowCenterX - product.shadowWidth / 2)}px`);
      product.shadow.style.setProperty("--rf-cutout-light-y", `${cursorY - (product.shadowCenterY - product.shadowHeight / 2)}px`);
      product.shadow.style.setProperty("--rf-cutout-light-radius", `${Math.max(70, width * .07)}px`);
      product.shadow.style.setProperty("--rf-cutout-light-keep", String(pointerInside ? .85 : 0));
    });
    if (!paused && !document.hidden && now - switchedAt > AUTOPLAY_MS) go(current + 1);
    raf = requestAnimationFrame(paint);
  };
  const startAnimation = () => { if (!reduced && !raf) raf = requestAnimationFrame(paint); };
  const stopAnimation = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
  const positionPointer = event => {
    const bounds = root.getBoundingClientRect();
    pointerX = event.clientX - bounds.left;
    pointerY = event.clientY - bounds.top;
    pointerInside = true;
  };
  const interactive = target => target && target.closest && target.closest("a,button");

  root.addEventListener("pointermove", positionPointer);
  root.addEventListener("pointerleave", () => { pointerInside = false; });
  root.addEventListener("pointerdown", event => { swipeStartX = interactive(event.target) ? null : event.clientX; });
  root.addEventListener("pointerup", event => {
    if (swipeStartX !== null && Math.abs(event.clientX - swipeStartX) > 50) go(current + (event.clientX < swipeStartX ? 1 : -1), { announce: true });
    swipeStartX = null;
    if (event.pointerType === "touch") pointerInside = false;
  });
  root.addEventListener("click", event => {
    const shop = event.target.closest && event.target.closest("[data-intro-product]");
    if (!shop || typeof window.openP !== "function") return;
    const itemIndex = catalog.findIndex(product => product.id === shop.dataset.introProduct);
    if (itemIndex < 0) return;
    event.preventDefault();
    window.openP(itemIndex, shop);
  });
  thumbnailNav.addEventListener("click", event => {
    const button = event.target.closest && event.target.closest("button[data-intro-index]");
    if (button) go(Number(button.dataset.introIndex), { announce: true });
  });
  [thumbnailNav, previous, next, infoLayer].forEach(element => {
    element.addEventListener("pointerenter", () => { paused = true; });
    element.addEventListener("pointerleave", () => { paused = false; switchedAt = performance.now(); });
    element.addEventListener("focusin", () => { paused = true; });
    element.addEventListener("focusout", () => { paused = false; switchedAt = performance.now(); });
  });
  previous.addEventListener("click", () => go(current - 1, { announce: true }));
  next.addEventListener("click", () => go(current + 1, { announce: true }));
  addEventListener("keydown", event => {
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag && /INPUT|TEXTAREA|SELECT/.test(tag)) return;
    if (event.key === "ArrowRight") go(current + 1, { announce: true });
    if (event.key === "ArrowLeft") go(current - 1, { announce: true });
  });
  addEventListener("resize", layout, { passive: true });
  addEventListener("visibilitychange", () => { if (!document.hidden) switchedAt = performance.now(); });
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (onScreen) startAnimation(); else stopAnimation();
  }).observe(root);

  const decodeImage = source => new Promise(resolve => {
    const image = new Image();
    const done = () => resolve();
    image.onload = done;
    image.onerror = done;
    image.src = source;
    if (typeof image.decode === "function") image.decode().then(done, done);
  });
  const fontsReady = document.fonts && document.fonts.ready ? document.fonts.ready.catch(() => {}) : Promise.resolve();
  const heroReady = Promise.all([fontsReady, ...products.map(product => decodeImage(product.src))]).then(() => {
    layout();
    pointerX = lightX = cursorX = width / 2;
    pointerY = lightY = cursorY = height * .1;
    enter(products[0]);
    updateUi();
    root.classList.add("is-ready");
    startAnimation();
  });

  window.__RF_INTRO = {
    whenHeroReady: () => heroReady,
    warmPool: () => heroReady,
    refresh: layout,
    nudge: direction => go(current + (direction < 0 ? -1 : 1), { announce: true }),
    getState: () => ({ current, count: productCount, ready: root.classList.contains("is-ready"), ids: products.map(product => product.id), activeId: products[current] && products[current].id, layout: products.map(product => ({ id: product.id, wordTop: product.wordTop, floorY: product.floorY, renderedBottom: product.renderedBottom, visualTop: product.visualTop, stageTop: product.stageTop, stageBottom: product.stageBottom })) }),
  };
})();
/* Typed public presentation: explicit native CSSOM, never a style-string interpreter. */
function applyPublicStyles(root){
  if(!root||!root.querySelectorAll)return;
  const position=value=>typeof value==="string"&&/^\d+(?:\.\d+)?% \d+(?:\.\d+)?%$/.test(value)&&value.split(" ").every(part=>Number(part.slice(0,-1))<=100)?value:"50% 60%";
  const number=(value,min,max,fallback)=>value!==""&&value!==null&&value!==undefined&&Number.isFinite(Number(value))&&Number(value)>=min&&Number(value)<=max?Number(value):fallback;
  root.querySelectorAll("[data-rf-crop],[data-rf-room],[data-rf-bar]").forEach(node=>{
    const data=node.dataset;
    if(data.rfCrop!==undefined||data.rfRoom!==undefined){
      let crop=null;
      if(data.rfCrop!==undefined&&Object.hasOwn(IX,data.rfCrop)){const gallery=productGallery(ITEMS[IX[data.rfCrop]]);crop={fp:gallery.thumbPos,fo:gallery.thumbOrigin,fs:gallery.thumbScale}}
      else if(data.rfRoom!==undefined&&/^(0|[1-9]\d*)$/.test(data.rfRoom))crop=ROOM_COVERS[Number(data.rfRoom)];
      node.style.setProperty("--fp",position(crop&&crop.fp));node.style.setProperty("--fo",position(crop&&crop.fo));
      node.style.setProperty("--fs",String(number(crop&&crop.fs,.1,4,1.14)));
    }
    if(data.rfBar!==undefined)node.style.setProperty("--w",number(data.rfBar,0,100,0)+"%");
  });
}
/* End typed public presentation. */
/* shop */
let cat="All",collectionFilter="",sort="f",ALLP=0,gc=0,ptb=0,imgEager=0;const cols=()=>Math.max(1,getComputedStyle($("#gd")).gridTemplateColumns.split(" ").length);const cats=["All","Seating","Bedroom","Dining","Storage"],wish=new Set(),img=it=>{const g=productGallery(it),eager=imgEager>0&&(imgEager--,1),ld=eager?'fetchpriority="high"':'loading="lazy"',wp=g.cardWebp?`<source type="image/webp" srcset="${g.cardWebp} 640w${g.heroWebp?", "+g.heroWebp+" 1200w":""}" sizes="(max-width:640px) 92vw,(max-width:1100px) 46vw,320px">`:"";return`<picture>${wp}<img src="${POSTER[it.id]}" alt="${it.n}" ${ld} decoding="async" data-rf-crop="${it.id}"></picture>`};
const ROOM_COVERS=[{title:"Living",cat:"Seating",src:"assets/room-covers/living-sunlit-lounge-suite.jpeg",webp:"assets/room-covers/living-sunlit-lounge-suite.webp",cardWebp:"assets/room-covers/living-sunlit-lounge-suite.card.webp",alt:"Living room featuring RIGHT SOFA and FLICK lounge chairs",fp:"50% 68%",fo:"50% 68%",fs:1.02},{title:"Bedroom",cat:"Bedroom",src:"assets/room-covers/bedroom-sunlit-suite-bed-wardrobe.jpeg",webp:"assets/room-covers/bedroom-sunlit-suite-bed-wardrobe.webp",cardWebp:"assets/room-covers/bedroom-sunlit-suite-bed-wardrobe.card.webp",alt:"Bedroom suite featuring RIGHT BED and DROBE 3 wardrobe",fp:"54% 62%",fo:"54% 62%",fs:1.02},{title:"Dining",cat:"Dining",src:"assets/room-covers/dining-sunlit-beechwood-table-set.jpeg",webp:"assets/room-covers/dining-sunlit-beechwood-table-set.webp",cardWebp:"assets/room-covers/dining-sunlit-beechwood-table-set.card.webp",alt:"Dining room featuring ETY solid beechwood dining set",fp:"50% 64%",fo:"50% 64%",fs:1.02}];
$("#rm").innerHTML=ROOM_COVERS.map((r,index)=>`<button class="rm rv" type="button" data-rf-action="setCat" data-rf-category="${r.cat}"><div><h3>${r.title}</h3><span>${ITEMS.filter(x=>x.g==r.cat).length} pieces</span></div><div class="a"><picture>${r.cardWebp?`<source type="image/webp" srcset="${r.cardWebp} 720w, ${r.webp} 1280w" sizes="(max-width:820px) 94vw, 44vw">`:""}<img src="${r.src}" alt="${r.alt}" fetchpriority="high" decoding="async" data-rf-room="${index}"></picture></div><div class="go">→</div></button>`).join("");applyPublicStyles($("#rm"));
$("#chs").innerHTML=cats.map((c,i)=>`<button class="${i?"":"on"}" data-rf-action="setCat" data-rf-category="${c}" data-rf-inline="1">${c}</button>`).join("");
function setCat(c,k){cat=c;collectionFilter="";$$("#chs button").forEach(b=>b.classList.toggle("on",b.textContent==c));grid();if(!k)$("#shop").scrollIntoView()}
$("#srt").onchange=e=>{sort=e.target.value;grid()};
const card=p=>`<article class="pc rv"><div class="pa"><button class="pa-main" type="button" data-rf-action="openP" data-rf-index="${IX[p.id]}" data-rf-opener="true" aria-label="View details for ${p.n}">${img(p)}</button><button class="hr gl ${wish.has(p.id)?"on":""}" data-rf-action="wl" data-rf-product="${p.id}" aria-label="Wishlist">${wish.has(p.id)?"♥":"♡"}</button><button class="qa gl" data-rf-action="add" data-rf-index="${IX[p.id]}">Add to cart</button></div><div class="pi"><div><b>${p.n}</b><small>${p.c} · ${p.m.split(",")[0]}</small></div><span>${p.v.length>1?"From ":""}${fmt(p.p)}</span></div></article>`;
const srt=(a,k)=>{if(k=="l")a.sort((x,y)=>x.p-y.p);if(k=="h")a.sort((x,y)=>y.p-x.p);return a};
function grid(){const selected=RF_CATEGORIES.find(c=>c.handle===collectionFilter),source=collectionFilter?productsForCollection(collectionFilter):ITEMS.filter(p=>cat=="All"||p.g==cat),a=srt(source.slice(),sort),limit=gc=cols(),shown=ALLP?a:a.slice(0,limit*3),mw=$("#moreWrap"),mb=$("#more");$("#collectionTitle").textContent=selected?selected.label:"Shop all";$("#ct2").textContent=a.length+" pieces";imgEager=4;$("#gd").innerHTML=a.length?shown.map(card).join(""):`<div class="collection-empty"><p>No ${selected?selected.label.toLowerCase():"products"} are available in this collection right now.</p><button class="btn o" type="button" data-rf-action="openC">Browse all pieces</button></div>`;applyPublicStyles($("#gd"));imgEager=0;if(mb)mb.textContent=a.length>shown.length?`View all ${ITEMS.length} products`:"View all products";if(mw)mw.hidden=!!ALLP||!a.length;rv()}
addEventListener("resize",()=>{if(!ALLP&&cols()!=gc)grid()});
const RF_POLICY_IDS=new Set(["delivery-policy","returns-policy","warranty-policy","privacy-policy","terms-policy"]);let policyFocusReturn=null;function openPolicyDialog(policyId,opener){if(!RF_POLICY_IDS.has(policyId))return;const dialog=$("#rfPolicyDialog"),target=$("#"+policyId);if(!dialog||!target)return;const custom=$("#rfCustomDialog");if(custom&&custom.open)closeCustomConsultation();policyFocusReturn=opener||document.activeElement;if(dialog.showModal&&!dialog.open)dialog.showModal();else dialog.setAttribute("open","");requestAnimationFrame(()=>{dialog.scrollTop=0;if(target.focus)target.focus({preventScroll:true});if(target.scrollIntoView)target.scrollIntoView({block:"start"})})}function closePolicyDialog(){const dialog=$("#rfPolicyDialog"),returnFocus=policyFocusReturn;policyFocusReturn=null;if(!dialog)return;if(dialog.close&&dialog.open)dialog.close();else dialog.removeAttribute("open");restoreFocus(returnFocus)}const policyDialogElement=$("#rfPolicyDialog");if(policyDialogElement)policyDialogElement.addEventListener("cancel",event=>{event.preventDefault();closePolicyDialog()});
let customFocusReturn=null;function openCustomConsultation(){const dialog=$("#rfCustomDialog");if(!dialog)return;customFocusReturn=document.activeElement;if(dialog.showModal&&!dialog.open)dialog.showModal();else dialog.setAttribute("open","");requestAnimationFrame(()=>{const call=$("#rfConsultationCall");if(call&&call.focus)call.focus()})}function closeCustomConsultation(){const dialog=$("#rfCustomDialog"),returnFocus=customFocusReturn;customFocusReturn=null;if(!dialog)return;if(dialog.close&&dialog.open)dialog.close();else dialog.removeAttribute("open");restoreFocus(returnFocus)}
/* all products: same site, shop section only, curtain transition */
let COP=0;
function closeMobNav(){$$("#nav,.ht").forEach(el=>el.classList.remove("mob-open"));$$("[data-rf-mob-toggle]").forEach(b=>b.setAttribute("aria-expanded","false"))}
function swapAll(on,t){ALLP=on;closeMobNav();document.body.classList.toggle("allp",!!on);grid();window.scrollTo(0,0);if(!on){if(window.__RF_INTRO)window.__RF_INTRO.refresh();try{$(t||"#shop").scrollIntoView({behavior:"instant"})}catch(e){const el=$(t||"#shop");if(el)el.scrollIntoView()}}navS()}
function curtain(fn){if(matchMedia("(prefers-reduced-motion: reduce)").matches){fn();return}if(ptb)return;ptb=1;const p=$("#pt"),inMs=innerWidth<820?420:720,outMs=innerWidth<820?480:820;p.classList.add("in");setTimeout(()=>{try{fn()}finally{p.classList.remove("in");p.classList.add("out");setTimeout(()=>{p.classList.remove("out");ptb=0},outMs)}},inMs)}
function openC(handle){if(COP)closeCheckout(null,{fromHistory:true});if(handle)collectionFilter=handle;else collectionFilter="";cat="All";$$("#chs button").forEach(b=>b.classList.toggle("on",b.textContent==="All"));closeCategoryMenus();closeMobNav();if(ALLP){grid();window.scrollTo({top:0,behavior:"smooth"});return}curtain(()=>{swapAll(1);try{history.pushState(null,"","#all")}catch(e){}})}
function closeC(t){if(!ALLP)return;collectionFilter="";cat="All";$$("#chs button").forEach(b=>b.classList.toggle("on",b.textContent==="All"));closeMobNav();curtain(()=>{swapAll(0,t);try{if(location.hash=="#all")history.replaceState(null,"",location.pathname+location.search)}catch(e){}})}
/* Native declarative actions: one owner for static and regenerated controls. */
let productCloseTimer=null;
function cancelProductClose(){clearTimeout(productCloseTimer);productCloseTimer=null}
function handlePublicAction(event){
  if(event.defaultPrevented||event.button>0)return;
  const target=event.target instanceof Element?event.target:event.target&&event.target.parentElement;
  const control=target&&target.closest("button[data-rf-action],a[data-rf-action]");
  if(!control||!control.isConnected||control.matches(":disabled,[aria-disabled='true']"))return;
  const data=control.dataset,integer=(value,max)=>/^(0|[1-9]\d*)$/.test(value||"")&&Number.isSafeInteger(Number(value))&&Number(value)<max?Number(value):-1;
  const index=integer(data.rfIndex,ITEMS.length),delta=data.rfDelta==="1"?1:data.rfDelta==="-1"?-1:0;
  switch(data.rfAction){
    case "openD":openD();break;
    case "closeD":closeD();break;
    case "openC":openC();break;
    case "closeC":if(data.rfTarget==="#shop")closeC(data.rfTarget);break;
    case "openCheckout":openCheckout();break;
    case "closeCheckout":if(data.rfTarget==="#shop"||data.rfTarget==="#top"){if(data.rfPrevent==="true")event.preventDefault();closeCheckout(data.rfTarget)}break;
    case "closeO":closeO();break;
    case "closeS":closeS();break;
    case "closePolicyDialog":closePolicyDialog();break;
    case "openPolicyDialog":
      if(["delivery-policy","returns-policy","warranty-policy","privacy-policy","terms-policy"].includes(data.rfPolicy)){
        event.preventDefault();if(data.rfCloseCart==="true")closeD();openPolicyDialog(data.rfPolicy,control);
      }break;
    case "openCustomConsultation":
      if(data.rfProduct===undefined)openCustomConsultation();else if(Object.hasOwn(IX,data.rfProduct))openCustomConsultation({productId:data.rfProduct});break;
    case "closeCustomConsultation":closeCustomConsultation();break;
    case "openP":if(index>=0)openP(index,data.rfOpener==="true"?control:undefined);break;
    case "wl":if(Object.hasOwn(IX,data.rfProduct))wl(data.rfProduct,control);break;
    case "setCat":if(cats.includes(data.rfCategory))setCat(data.rfCategory,data.rfInline==="1"?1:undefined);break;
    case "add":
      if(index<0)break;
      if(data.rfCurrent==="true"){if(cp===ITEMS[index]&&cp.v[cv_]&&cp.v[cv_].inStock!==false)add(index,cv_,cq)}
      else if(ITEMS[index].v[0]?.inStock!==false)add(index,0);break;
    case "buyNow":if(index>=0&&cp===ITEMS[index]&&cp.v[cv_]&&cp.v[cv_].inStock!==false)buyNow(index,cv_,cq);break;
    case "chg":{const line=integer(data.rfIndex,cart.length);if(line>=0&&delta)chg(line,delta);break}
    case "qty":if(cp&&delta)qty(delta);break;
    case "selV":{const variant=integer(data.rfVariant,cp?.v.length||0);if(variant>=0)selV(variant);break}
    case "startAR":if(cp)startAR();break;
  }
}
document.addEventListener("click",handlePublicAction);
/* End native declarative actions. */
document.addEventListener("click",e=>{const a=e.target.closest('a[href^="#"]');if(!a)return;closeMobNav();if(!ALLP||COP)return;e.preventDefault();const h=a.getAttribute("href");h=="#shop"?window.scrollTo({top:0,behavior:"smooth"}):closeC(h)});
function wl(id,b){wish.has(id)?wish.delete(id):wish.add(id);b.classList.toggle("on");b.textContent=wish.has(id)?"♥":"♡"}
/* cart + integrated checkout (single source of state) */
let cart=[];try{const raw=JSON.parse(localStorage.getItem("rf-cart")||"[]");if(Array.isArray(raw))cart=raw}catch(e){}
let rfCartApplication=null;
const save=()=>{if(rfCartApplication)return;try{localStorage.setItem("rf-cart",JSON.stringify(cart))}catch(e){}};
function resolveCartLine(x,strict=false){if(!x||typeof x!=="object")return null;if(strict===true&&typeof x.productId==="string"&&IX[x.productId]==null)return null;const pi=typeof x.productId==="string"&&IX[x.productId]!=null?IX[x.productId]:x.i,p=ITEMS[pi];if(!p)return null;let vi=typeof x.variantId==="string"?p.v.findIndex(v=>v.id===x.variantId):-1;if(strict===true&&typeof x.variantId==="string"&&vi<0)return null;if(vi<0&&typeof x.variantLabel==="string")vi=p.v.findIndex(v=>v.l===x.variantLabel);if(vi<0)vi=x.vi;if(!p.v[vi])return null;return{i:pi,vi,q:Math.max(1,Math.min(20,Math.round(+x.q||1))),productId:p.id,variantId:p.v[vi].id,variantLabel:p.v[vi].l}}
cart=cart.map(resolveCartLine).filter(Boolean);
/* Explicit application handoff; declaring this hook does not enable checkout. */
function connectStorefrontCart(actions){
  const container=$("#coView .co-main");
  if(rfCartApplication||!container||!actions||typeof actions.change!=="function"||typeof actions.route!=="function")throw new Error("Cart unavailable");
  rfCartApplication=actions;
  return Object.freeze({container,notice(message){toast(message)},
    seed(){const raw=JSON.parse(localStorage.getItem("rf-cart")||"[]");if(!Array.isArray(raw))throw new Error("Review cart");return raw.map(line=>{const resolved=resolveCartLine(line,true);if(!resolved)throw new Error("Review cart");return resolved})},
    render(lines){const next=lines.map(line=>{if(!line||typeof line.productId!=="string"||typeof line.variantId!=="string")throw new Error("Review cart");const resolved=resolveCartLine(line,true);if(!resolved)throw new Error("Review cart");return resolved});cart=next;rc()}
  });
}
function renderCheckoutSummary(){const root=$("#items"),cnt=$("#coItemCount"),sub=$("#subtotalVal"),totEl=$("#total");if(!root||!cnt||!sub||!totEl)return;const totalQty=cart.reduce((s,x)=>s+x.q,0),subtotal=cart.reduce((s,x)=>s+ITEMS[x.i].v[x.vi].p*x.q,0),delivery=cart.length?1000:0;$$("[data-rf-cart-shipping]").forEach(row=>row.hidden=!cart.length);cnt.textContent=totalQty===1?"1 piece":totalQty+" pieces";sub.textContent=fmt(subtotal);totEl.textContent=fmt(subtotal+delivery);if(!cart.length){root.innerHTML='<div class="co-empty"><p>Your cart is currently empty.</p><button class="btn o" type="button" data-rf-action="closeCheckout" data-rf-target="#shop">Browse collection</button></div>';return}root.innerHTML=cart.map((x,idx)=>{const p=ITEMS[x.i],v=p.v[x.vi],g=productGallery(p),src=g.hero||POSTER[p.id],wp=g.cardWebp?`<source type="image/webp" srcset="${g.cardWebp}">`:"";return`<div class="co-item" data-product-id="${p.id}" data-variant-id="${v.id}"><div class="co-thumb"><picture>${wp}<img src="${src}" alt="${p.n}" decoding="async" data-rf-crop="${p.id}"></picture></div><div class="co-item-meta"><b>${p.n}</b><small>${p.v.length>1?v.l+" · ":""}${fmt(v.p)}</small><div class="co-qty" aria-label="Quantity for ${p.n}"><button type="button" data-co-idx="${idx}" data-co-delta="-1" aria-label="Decrease quantity">−</button><span>${x.q}</span><button type="button" data-co-idx="${idx}" data-co-delta="1" aria-label="Increase quantity">+</button></div></div><span class="co-line-price">${fmt(v.p*x.q)}</span></div>`}).join("");applyPublicStyles(root)}
function add(i,vi,q=1){const p=ITEMS[i],v=p&&p.v[vi];if(!p||!v||v.inStock===false)return;if(typeof rfCartApplication!=="undefined"&&rfCartApplication){rfCartApplication.change(p.id,v.id,Math.max(1,Math.min(20,Math.round(+q||1))));return}cart=cart.map(resolveCartLine).filter(Boolean);const dq=Math.max(1,Math.min(20,Math.round(+q||1))),k=cart.find(x=>x.productId===p.id&&x.variantId===v.id);if(k)k.q=Math.min(20,k.q+dq);else if(cart.length<30)cart.push({i,vi,q:dq,productId:p.id,variantId:v.id,variantLabel:v.l});save();rc();$$(".cc").forEach(b=>{b.classList.add("bump");setTimeout(()=>b.classList.remove("bump"),300)});toast(p.n+" added to cart")}
function chg(i,d){if(!cart[i])return;if(typeof rfCartApplication!=="undefined"&&rfCartApplication){rfCartApplication.change(cart[i].productId,cart[i].variantId,d);return}cart[i].q=Math.min(20,cart[i].q+d);if(cart[i].q<1)cart.splice(i,1);save();rc()}
function rc(){cart=cart.map(resolveCartLine).filter(Boolean);const pz=x=>ITEMS[x.i].v[x.vi].p,n=cart.reduce((a,x)=>a+x.q,0),tot=cart.reduce((a,x)=>a+x.q*pz(x),0);$$(".cc").forEach(b=>b.textContent=n);$("#st").textContent=fmt(tot);
$("#ci").innerHTML=cart.length?cart.map((x,i)=>{const p=ITEMS[x.i],v=p.v[x.vi];return`<div class="it"><div class="rt">${img(p)}</div><div><b>${p.n}</b><small>${p.v.length>1?v.l+" · ":""}${fmt(v.p)}</small><br><div class="qt"><button data-rf-action="chg" data-rf-index="${i}" data-rf-delta="-1">−</button><b>${x.q}</b><button data-rf-action="chg" data-rf-index="${i}" data-rf-delta="1">+</button></div></div><b>${fmt(v.p*x.q)}</b></div>`}).join(""):`<div class="em">Your cart is empty.<br>Find something you love.</div>`;applyPublicStyles($("#ci"));if(typeof renderCheckoutSummary==="function")renderCheckoutSummary()}
let cartFocusReturn=null,productFocusReturn=null;function restoreFocus(el){if(el&&typeof el.focus==="function")el.focus()}function openD(){if(typeof closeMobNav==="function")closeMobNav();cartFocusReturn=document.activeElement;const shade=$("#sc"),drawer=$("#dr");shade.classList.add("show");drawer.classList.add("show");if(drawer.setAttribute)drawer.setAttribute("aria-hidden","false");requestAnimationFrame(()=>{const close=drawer.querySelector&&drawer.querySelector("button");if(close&&close.focus)close.focus()})}function closeD(){const shade=$("#sc"),drawer=$("#dr");shade.classList.remove("show");drawer.classList.remove("show");if(drawer.setAttribute)drawer.setAttribute("aria-hidden","true");const returnFocus=cartFocusReturn;cartFocusReturn=null;restoreFocus(returnFocus)}
function openCheckout(opts){opts=opts||{};closeS();closeCategoryMenus();if(typeof closeMobNav==="function")closeMobNav();closeD();if(ov.classList.contains("full")||ov.classList.contains("show"))closeO(1,true);COP=1;document.body.classList.add("cop");const v=$("#coView");if(v)v.hidden=false;document.title="Your cart · RIGHT FURNITURE";renderCheckoutSummary();window.scrollTo(0,0);navS();if(!opts.fromHistory&&location.hash!=="#checkout")try{history.pushState({view:"checkout"},"",location.pathname+location.search+"#checkout")}catch(e){}if(typeof rfCartApplication!=="undefined"&&rfCartApplication)rfCartApplication.route()}
function closeCheckout(target,opts){opts=opts||{};if(!COP)return;COP=0;document.body.classList.remove("cop");const v=$("#coView");if(v)v.hidden=true;document.title="RIGHT FURNITURE · Premium furniture";if(!opts.fromHistory&&location.hash==="#checkout")try{history.replaceState(null,"",location.pathname+location.search+(ALLP?"#all":""))}catch(e){}if(!ALLP&&window.__RF_INTRO)window.__RF_INTRO.refresh();navS();rv();if(target){if(ALLP&&target!=="#shop")closeC(target);else try{$(target).scrollIntoView({behavior:"smooth"})}catch(e){}}if(typeof rfCartApplication!=="undefined"&&rfCartApplication)rfCartApplication.route()}
$("#items").addEventListener("click",e=>{const btn=e.target.closest("button[data-co-idx]");if(btn)chg(+btn.dataset.coIdx,+btn.dataset.coDelta)});
/* product page with frameless variable-size Photo & 3D stage */
const RF_DEFAULT_SPLIT=60,RF_3D_FILL_W=.8,RF_3D_FILL_H=.82,ov=$("#ov");let from,cp,cv_=0,cq=1,pv=null,rfStatUnit="cm",rfStageMode="photo",rfLoaded3dKey="",rf3dReqId=0,rfSplitPct=RF_DEFAULT_SPLIT,rfSplitRO=null,rfPhotoMeta=null;
ov.addEventListener("transitionend",e=>{if(e.target===ov&&ov.classList.contains("full")){syncRightDockWidth();fitProductPhoto();if(pv){pv.fit();if(rfStageMode==="3d"&&pv.r&&pv.sc&&pv.cam)pv.r.render(pv.sc,pv.cam)}}});
function syncRightDockWidth(){const layout=$("#rfProductLayout"),card=$("#rfDetailsCard");if(!layout||!card)return;const sbw=Math.max(0,(card.offsetWidth||0)-(card.clientWidth||0));layout.style.setProperty("--rf-sbw",sbw+"px")}
function clampSplitPct(pct,totalW){const minPx=340,w=totalW>859?totalW:1440,lo=Math.max(36,Math.ceil(minPx/w*100)),hi=Math.min(76,Math.floor((w-minPx-18)/w*100)),safeHi=Math.max(lo,hi);return Math.max(lo,Math.min(safeHi,Math.round(pct*10)/10))}
function fitProductPhoto(meta){if(meta)rfPhotoMeta=meta;const frame=$("#rfGalleryFrame"),vp=$("#rfStageViewport")||frame,img=$("#rfGalleryImage");if(!frame||!img)return null;const W=vp.clientWidth||frame.clientWidth,H=vp.clientHeight||frame.clientHeight;if(!W||!H)return null;const m=rfPhotoMeta||{},nw=m.w||img.naturalWidth||1200,nh=m.h||img.naturalHeight||900,bx=Array.isArray(m.box)&&m.box.length===4?m.box:[.05,.05,.9,.9],desc=((m.description||"")+" "+(m.src||"")).toLowerCase(),isDim=/dimension|measurement/.test(desc),isClose=bx[2]*bx[3]>.78&&!isDim,pad=isDim?.04:.03,rx0=Math.max(0,bx[0]-pad),ry0=Math.max(0,bx[1]-pad),rx1=Math.min(1,bx[0]+bx[2]+pad),ry1=Math.min(1,bx[1]+bx[3]+pad),rw=Math.max(.2,rx1-rx0),rh=Math.max(.2,ry1-ry0),sContain=Math.min(W/nw,H/nh),sCover=Math.max(W/nw,H/nh),sSafe=Math.min(W/(nw*rw),H/(nh*rh)),sW=W/(nw*Math.min(1,rw+.05)),coverCropX=Math.max(0,(nw*sCover-W)/(nw*sCover)),coverCropY=Math.max(0,(nh*sCover-H)/(nh*sCover)),s=isDim?Math.min(sSafe,Math.max(sContain,sW)):isClose?(coverCropX<=.2&&coverCropY<=.2?sCover:sContain):Math.max(sContain,Math.min(sSafe,Math.max(sW,Math.min(sSafe,sCover*.92)))),iw=Math.max(1,Math.round(nw*s)),ih=Math.max(1,Math.round(nh*s)),cx=(rx0+rx1)/2,cy=(ry0+ry1)/2,lx=iw<=W?Math.round((W-iw)/2):Math.round(Math.max(W-iw,Math.min(0,W/2-cx*iw))),ly=ih<=H?Math.round((H-ih)/2):Math.round(Math.max(H-ih,Math.min(0,H/2-cy*ih))),visW=Math.min(W,iw),visH=Math.min(H,ih),cropX=Math.max(0,(iw-W)/iw),cropY=Math.max(0,(ih-H)/ih),furnW=Math.round(nw*bx[2]*s),furnH=Math.round(nh*bx[3]*s);if(img.style){img.style.width=iw+"px";img.style.height=ih+"px";img.style.left=lx+"px";img.style.top=ly+"px";img.style.transform="none"}return{iw,ih,lx,ly,visW,visH,cropX,cropY,furnW,furnH,W,H}}
function applyProductSplit(pct,totalW){const layout=$("#rfProductLayout"),handle=$("#rfSplitHandle"),w=totalW||(layout&&layout.clientWidth)||1440,lo=clampSplitPct(0,w),hi=clampSplitPct(100,w);rfSplitPct=clampSplitPct(pct,w);const cur=rfSplitPct<=lo+.2?"e-resize":rfSplitPct>=hi-.2?"w-resize":"ew-resize";if(layout){layout.style.setProperty("--rf-split",rfSplitPct+"%");layout.style.setProperty("--rf-drag-cursor",cur)}if(handle){handle.style.cursor=cur;handle.setAttribute("aria-valuemin",String(Math.round(lo)));handle.setAttribute("aria-valuemax",String(Math.round(hi)));handle.setAttribute("aria-valuenow",String(Math.round(rfSplitPct)))}syncRightDockWidth();if(typeof fitProductPhoto==="function")fitProductPhoto();if(pv){pv.fit();if(rfStageMode==="3d"&&pv.r&&pv.sc&&pv.cam)pv.r.render(pv.sc,pv.cam)}}
function bindProductSplit(){const handle=$("#rfSplitHandle"),body=$("#rfProductBody"),layout=$("#rfProductLayout"),card=$("#rfDetailsCard"),vp=$("#rfStageViewport");if(!handle||!body||!layout)return;let dragging=false;handle.addEventListener("pointerdown",e=>{if(e.button&&e.button!==0)return;e.preventDefault();dragging=true;layout.classList.add("is-resizing");if(handle.setPointerCapture)try{handle.setPointerCapture(e.pointerId)}catch(_){}});handle.addEventListener("pointermove",e=>{if(!dragging)return;const r=body.getBoundingClientRect();if(!r.width)return;applyProductSplit((e.clientX-r.left)/r.width*100,body.clientWidth)});const stop=e=>{if(!dragging)return;dragging=false;layout.classList.remove("is-resizing");if(e&&e.pointerId!=null&&handle.releasePointerCapture)try{handle.releasePointerCapture(e.pointerId)}catch(_){}};handle.addEventListener("pointerup",stop);handle.addEventListener("pointercancel",stop);handle.addEventListener("lostpointercapture",stop);handle.addEventListener("dblclick",()=>applyProductSplit(RF_DEFAULT_SPLIT,body.clientWidth));handle.addEventListener("keydown",e=>{const step=e.shiftKey?5:2,w=body.clientWidth;if(e.key==="ArrowLeft"){e.preventDefault();applyProductSplit(rfSplitPct-step,w)}else if(e.key==="ArrowRight"){e.preventDefault();applyProductSplit(rfSplitPct+step,w)}else if(e.key==="Home"){e.preventDefault();applyProductSplit(0,w)}else if(e.key==="End"){e.preventDefault();applyProductSplit(100,w)}else if(e.key==="Enter"){e.preventDefault();applyProductSplit(RF_DEFAULT_SPLIT,w)}});if(rfSplitRO){rfSplitRO.disconnect();rfSplitRO=null}if(typeof ResizeObserver==="function"){rfSplitRO=new ResizeObserver(()=>{syncRightDockWidth();if(!dragging&&body.clientWidth>859)applyProductSplit(rfSplitPct,body.clientWidth);else if(typeof fitProductPhoto==="function")fitProductPhoto()});rfSplitRO.observe(body);if(card)rfSplitRO.observe(card);if(vp)rfSplitRO.observe(vp)}applyProductSplit(rfSplitPct,body.clientWidth)}
function productGallery(p){return window.RF_PRODUCT_GALLERIES[p.id]||{hero:POSTER[p.id],closeup:POSTER[p.id],images:[{src:POSTER[p.id],alt:p.n,description:"front"}]}}
function productDetailData(p){const all=window.RF_PRODUCT_DETAILS||{},base=all.default||{},item=all[p.id]||{};return{...base,...item,sections:item.sections||base.sections||[],profile:item.profile||base.profile||[]}}
function parseVariantDims(p,vi,d){const v=p.v[vi]||p.v[0],map=d.dims||{};if(map[v.l])return map[v.l];if(map.Standard)return map.Standard;const nums=(v.z||"").match(/\d+(?:\.\d+)?/g);return nums&&nums.length>=2?nums.slice(0,3).map(Number):[120,80,80]}
function fmtAxisVal(cm){return rfStatUnit==="m"?(cm/100).toFixed(2)+" m":Math.round(cm)+" cm"}
function updateProductStats(){if(!cp)return;const box=$("#rfDimBars");if(!box)return;const d=productDetailData(cp),vals=parseVariantDims(cp,cv_,d),labels=d.dimLabels||["Width","Depth","Height"],refCm=300;box.innerHTML=vals.map((cm,idx)=>{const pct=Math.max(10,Math.min(100,Math.round(cm/refCm*100)));return`<div class="rf-dim-row"><div class="rf-bar-head"><span>${labels[idx]||"Axis"}</span><b>${fmtAxisVal(cm)}</b></div><i class="rf-bar-track"><i class="rf-bar-fill" data-rf-bar="${pct}"></i></i></div>`}).join("");applyPublicStyles(box);document.querySelectorAll("[data-rf-unit]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.rfUnit===rfStatUnit)))}
function setStageSplash(on,pct){const sp=$("#rf3dSplash"),fill=$("#rf3dSplashFill"),txt=$("#rf3dSplashText");if(!sp)return;clearTimeout(sp._t);const val=Math.max(8,Math.min(100,Math.round(pct||16)));if(fill)fill.style.width=val+"%";if(txt)txt.textContent="Loading 3D object · "+val+"%";if(on){sp.hidden=false;sp.classList.remove("is-done");sp.setAttribute("aria-busy","true")}else{sp.setAttribute("aria-busy","false");sp.classList.add("is-done");sp._t=setTimeout(()=>{if(sp.classList.contains("is-done"))sp.hidden=true},290)}}
async function loadProduct3D(force){if(!cp||!pv)return false;const key=cp.id+":"+cv_;if(!force&&rfLoaded3dKey===key){setStageSplash(false,100);$("#rfModelFallback").hidden=true;pv.fit();pv.r.render(pv.sc,pv.cam);return true}const req=++rf3dReqId,files=modelVariant(cp.id,cv_);$("#rfModelFallback").hidden=true;setStageSplash(true,16);try{const ok=await pv.show(cp.id,0,variantScaleX(cp,cv_,files),{ay:cp.ay,modelFile:files&&files.glb,onProgress:pct=>{if(req===rf3dReqId)setStageSplash(true,pct)}});if(req!==rf3dReqId)return ok;if(ok){rfLoaded3dKey=key;setStageSplash(false,100);$("#rfModelFallback").hidden=true}else{rfLoaded3dKey="";setStageSplash(false,100);$("#rfModelFallback").hidden=false}return ok}catch(e){if(req===rf3dReqId){rfLoaded3dKey="";setStageSplash(false,100);$("#rfModelFallback").hidden=false}return false}}
function mountProductViewer(){if(pv)return pv;const c=$("#dvc");if(!c||!T)return null;try{pv=new V(c,1,1);pv.autoFloor=1;pv.look=0;pv.el=.26;pv.on=rfStageMode==="3d"?1:0;pv.cfg=v=>{const a=Math.max(.38,v.cam.aspect),t=Math.tan(v.cam.fov*Math.PI/360),u=v.cur&&v.cur.userData,sx=v.sx||1,sw=u&&u.sz?Math.max(u.sz.x*sx,Math.hypot(u.sz.x*sx,u.sz.z)*.82)*u.b:2.55*sx,sh=u&&u.sz?(u.sz.y*Math.cos(v.el)+u.sz.z*Math.sin(v.el)*.5)*u.b:1.75,dW=sw*.5/(t*a*RF_3D_FILL_W),dH=sh*.5/(t*RF_3D_FILL_H);v.D=Math.max(1.75,Math.pow(Math.pow(dW,6)+Math.pow(dH,6),1/6))/v.k};pv.onI=()=>{const h=$("#rf3dHint");if(h)h.classList.add("off")};pv.fit();c.addEventListener("wheel",e=>{e.preventDefault();if(!pv)return;pv.k=Math.max(.65,Math.min(1.85,pv.k*(e.deltaY<0?1.08:.92)));pv.fit();pv.r.render(pv.sc,pv.cam);const h=$("#rf3dHint");if(h)h.classList.add("off")},{passive:false});const rb=$("#rfModelReset");if(rb)rb.onclick=()=>{if(pv){pv.k=1;pv.yaw=0;pv.pit=0;pv.vy=0;pv.sweep=1;pv.fit();pv.r.render(pv.sc,pv.cam)}};return pv}catch(e){pv=null;return null}}
function ensureProduct3DViewer(){return ensureThree().then(()=>(ov.classList.contains("show")||ov.classList.contains("full"))?mountProductViewer():null)}
function setStageMode(mode){rfStageMode=mode==="3d"?"3d":"photo";const st=$("#rfMainStage"),lens=$("#rfGalleryLens");if(st)st.dataset.stageMode=rfStageMode;document.querySelectorAll("#rfStageToggle [data-stage-mode]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.stageMode===rfStageMode)));if(lens)lens.classList.remove("on");if(rfStageMode==="3d"){if(!pv&&typeof T!=="undefined"&&T&&typeof mountProductViewer==="function")mountProductViewer();if(pv){pv.on=1;pv.fit();loadProduct3D()}else if(typeof ensureProduct3DViewer==="function"){setStageSplash(true,12);ensureProduct3DViewer().then(v=>{if(rfStageMode==="3d"&&v){v.on=1;v.fit();loadProduct3D()}else if(rfStageMode==="3d"){setStageSplash(false,100);const fb=$("#rfModelFallback");if(fb)fb.hidden=false}}).catch(()=>{if(rfStageMode==="3d"){setStageSplash(false,100);const fb=$("#rfModelFallback");if(fb)fb.hidden=false}})}}else if(pv)pv.on=0}
function renderProductDetails(p,i){const d=productDetailData(p),sections=d.sections||[],profile=d.profile||[];$("#rfDetailsCard").innerHTML=`<header class="rf-card-head"><div class="rf-card-eyebrow"><span class="lb">${p.c} · ${p.g}</span>${d.extraMetric?`<span class="rf-head-tag">${d.extraMetric}</span>`:""}</div><div class="rf-card-title"><h2>${p.n}</h2></div><div class="rf-head-price-row"><div class="rf-detail-price" id="rfDetailPrice">${fmt(p.v[cv_].p)}</div><span class="rf-head-dim" id="rfHeadDim">${p.v[cv_].z}</span></div></header><div class="rf-card-body"><section class="rf-card-sec"><div class="rf-sec-top"><span class="lb">Overview</span><span class="rf-sec-meta">${p.f}</span></div><p class="rf-detail-description">${p.d}</p></section><section class="rf-card-sec rf-stats" id="rfStatsStudio" aria-label="Dimensions and scale"><div class="rf-stats-top"><span class="lb">Dimensions & scale</span><div class="rf-unit-switch" role="group" aria-label="Measurement unit"><button type="button" data-rf-unit="cm" aria-pressed="${rfStatUnit==="cm"}">cm</button><button type="button" data-rf-unit="m" aria-pressed="${rfStatUnit==="m"}">m</button></div></div><div class="rf-dim-bars" id="rfDimBars"></div></section>${profile.length?`<section class="rf-card-sec" id="rfProfSection" aria-label="Craft and material profile"><div class="rf-sec-top"><span class="lb">Craft & material profile</span><span class="rf-sec-meta">${p.m.split(",")[0]}</span></div><div class="rf-prof-list" id="rfProfList">${profile.map(r=>`<div class="rf-prof-row"><div class="rf-bar-head"><span>${r.label}</span><b>${r.value}</b></div><i class="rf-bar-track"><i class="rf-bar-fill" data-rf-bar="${r.pct}"></i></i>${r.note?`<p class="rf-detail-description rf-detail-craft">${r.note}</p>`:""}</div>`).join("")}</div></section>`:""}<section class="rf-card-sec"><div class="rf-sec-top"><span class="lb">Specifications</span></div><dl class="rf-detail-facts"><dt>Dimensions</dt><dd id="rfDimension">${p.v[cv_].z}</dd>${d.extraMetric?`<dt>Key detail</dt><dd>${d.extraMetric}</dd>`:""}<dt>Materials</dt><dd>${p.m}</dd><dt>Finish</dt><dd id="rfSpecFinish">${p.f}</dd><dt>Fixed shipping</dt><dd>EGP 1,000.</dd><dt>Warranty</dt><dd>${d.warranty||"1-year warranty."}</dd><dt>Inspection</dt><dd>Inspect before accepting shipment.</dd><dt>Issue resolution</dt><dd>For damage or another issue, 14 days for repair, replacement, or refund.</dd></dl></section><div class="rf-acc-list">${sections.map((x,idx)=>`<details class="rf-acc"${idx===0?" open":""}><summary>${x.title}</summary><p>${x.text}</p></details>`).join("")}</div></div>`;applyPublicStyles($("#rfDetailsCard"));const sv=$("#rfSaveBtn");if(sv)sv.onclick=function(){const on=!wish.has(p.id);on?wish.add(p.id):wish.delete(p.id);this.classList.toggle("on",on);this.setAttribute("aria-pressed",String(on));this.querySelector("svg").setAttribute("fill",on?"currentColor":"none");grid();toast(on?p.n+" saved":p.n+" removed from saved")};renderProductGallery(p);updateProductStats();const studio=$("#rfStatsStudio");if(studio)studio.onclick=e=>{const ub=e.target.closest("[data-rf-unit]");if(ub){rfStatUnit=ub.dataset.rfUnit;updateProductStats()}};syncRightDockWidth()}
function renderProductGallery(p){const gallery=productGallery(p),images=gallery.images&&gallery.images.length?gallery.images:[{src:gallery.hero,alt:p.n,description:"product view"}],img=$("#rfGalleryImage"),thumbs=$("#rfGalleryThumbs"),frame=$("#rfGalleryFrame"),lens=$("#rfGalleryLens"),canvas=$("#rfGalleryLensCanvas"),useW=typeof WEBP_OK!=="undefined"&&WEBP_OK;let current=0,sx=0,sy=0,recovering=false,requestId=0,progression=null,afterPaint=typeof requestAnimationFrame==="function"?requestAnimationFrame:fn=>fn();thumbs.innerHTML=images.map((x,i)=>`<button type="button" data-gallery-index="${i}" aria-label="Show image ${i+1}: ${x.alt}" aria-pressed="${i===0}" aria-current="${i===0}"><picture>${x.thumbWebp?`<source type="image/webp" srcset="${x.thumbWebp}">`:""}<img src="${x.src}" alt="" decoding="async"></picture></button>`).join("");const queueUpgrade=state=>{const next=state.sources[state.stage+1];if(!next||state!==progression||state.id!==requestId||recovering)return;const candidate=new Image();candidate.decoding="async";if("fetchPriority" in candidate)candidate.fetchPriority="low";candidate.onload=()=>Promise.resolve(typeof candidate.decode==="function"&&candidate.decode()).catch(()=>{}).then(()=>{if(state!==progression||state.id!==requestId||recovering)return;state.stage++;img.classList.remove("rf-quality-upgrading");void img.offsetWidth;img.classList.add("rf-quality-upgrading");img.src=next;state.src=img.src});candidate.onerror=()=>{if(state!==progression||state.id!==requestId)return;state.stage++;queueUpgrade(state)};candidate.src=next};const show=i=>{current=(i+images.length)%images.length;const x=images[current],sources=useW&&typeof productImageProgression==="function"?productImageProgression(x):[],first=sources[0]||x.src;recovering=false;const state=progression={id:++requestId,sources,stage:0,src:""};img.fetchPriority=current===0?"high":"auto";img.loading="eager";img.srcset="";img.sizes="";img.width=x.w||0;img.height=x.h||0;img.classList.remove("rf-quality-upgrading");img.src=first;state.src=img.src;img.alt=x.alt;if(typeof fitProductPhoto==="function")fitProductPhoto(x);thumbs.querySelectorAll("button").forEach((b,n)=>{const on=String(n===current);b.setAttribute("aria-current",on);b.setAttribute("aria-pressed",on);if(n===current&&b.scrollIntoView)b.scrollIntoView({block:"nearest",inline:"nearest"})});lens.classList.remove("on")};const recover=()=>{const x=images[current];if(recovering||!x||!x.src)return;recovering=true;requestId++;progression=null;img.srcset="";img.sizes="";img.classList.remove("rf-quality-upgrading");img.src=x.src;if(typeof fitProductPhoto==="function")fitProductPhoto(x)};if(img&&img.addEventListener){img.addEventListener("load",()=>{const state=progression;if(typeof fitProductPhoto==="function")fitProductPhoto(images[current]);if(state&&state.id===requestId&&!recovering&&(!state.src||!img.currentSrc||img.currentSrc===state.src))afterPaint(()=>queueUpgrade(state))});img.addEventListener("error",recover);}if(frame&&frame.addEventListener){frame.addEventListener("pointerdown",e=>{if(e.pointerType==="mouse")return;sx=e.clientX;sy=e.clientY});frame.addEventListener("pointerup",e=>{if(e.pointerType==="mouse"||!sx)return;const dx=e.clientX-sx,dy=e.clientY-sy;sx=sy=0;if(Math.abs(dx)>42&&Math.abs(dx)>Math.abs(dy)*1.35)show(current+(dx<0?1:-1))})}thumbs.onclick=e=>{const b=e.target.closest("button[data-gallery-index]");if(!b)return;show(+b.dataset.galleryIndex);if(rfStageMode!=="photo")setStageMode("photo")};thumbs.addEventListener("wheel",e=>{if(thumbs.scrollWidth>thumbs.clientWidth&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();thumbs.scrollLeft+=e.deltaY}},{passive:false});$("#rfGalleryPrev").onclick=()=>show(current-1);$("#rfGalleryNext").onclick=()=>show(current+1);const size=164,dpr=Math.min(devicePixelRatio||1,2);canvas.width=canvas.height=size*dpr;const ctx=canvas.getContext("2d");img.addEventListener("pointermove",e=>{if(e.pointerType!=="mouse"||rfStageMode!=="photo"||!img.naturalWidth)return;const b=frame.getBoundingClientRect(),ib=img.getBoundingClientRect(),scale=Math.min(ib.width/img.naturalWidth,ib.height/img.naturalHeight),ox=(ib.width-img.naturalWidth*scale)/2,oy=(ib.height-img.naturalHeight*scale)/2,lx=e.clientX-b.left,ly=e.clientY-b.top,cx=(e.clientX-ib.left-ox)/scale,cy=(e.clientY-ib.top-oy)/scale;if(cx<0||cy<0||cx>img.naturalWidth||cy>img.naturalHeight){lens.classList.remove("on");return}lens.style.left=(lx-size/2)+"px";lens.style.top=(ly-size/2)+"px";ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,size,size);ctx.save();ctx.beginPath();ctx.arc(size/2,size/2,size/2-1,0,Math.PI*2);ctx.clip();const sw=size/(2.2*scale),sh=size/(2.2*scale);ctx.drawImage(img,Math.max(0,Math.min(img.naturalWidth-sw,cx-sw/2)),Math.max(0,Math.min(img.naturalHeight-sh,cy-sh/2)),sw,sh,0,0,size,size);ctx.restore();lens.classList.add("on")});img.addEventListener("pointerleave",()=>lens.classList.remove("on"));show(0)}
function updateProductAR(){const files=modelVariant(cp.id,cv_),link=$("#rfQuickLook"),button=$("#rfArButton");if(!files){link.hidden=true;button.hidden=true;return}link.href=(typeof modelUrl==="function"?modelUrl(files.usdz):files.usdz)+"#allowsContentScaling=0";link.hidden=!RF_HAS_QUICKLOOK;button.hidden=RF_HAS_QUICKLOOK;button.dataset.modelFile=files.glb;button.dataset.usdz=files.usdz}
function openP(i,el){cancelProductClose();productFocusReturn=el||document.activeElement;closeS();closeMobNav();cp=ITEMS[i];cv_=defaultVariantIndex(cp);cq=1;rfSplitPct=RF_DEFAULT_SPLIT;rfStageMode="photo";rfLoaded3dKey="";rf3dReqId++;if(pv){pv.kill();pv=null}from=el?el.getBoundingClientRect():{top:innerHeight/2,left:innerWidth/2,width:0,height:0};const p=cp,v0=p.v[cv_],inStock=v0.inStock!==false,gallery=productGallery(p),heroImage=gallery.images&&gallery.images[0]||{src:gallery.hero,webp:gallery.heroWebp,w:1200,h:900},heroProgression=WEBP_OK&&typeof productImageProgression==="function"?productImageProgression(heroImage):[],heroUrl=heroProgression[0]||gallery.hero,cartN=cart.reduce((a,x)=>a+x.q,0),saved=wish.has(p.id),arIcon='<span class="rf-ar-badge">AR</span>';$("#oc").innerHTML=`<div class="rf-product-layout" id="rfProductLayout"><button type="button" class="cb rf-corner-cart" data-rf-action="openD">Cart <b class="cc">${cartN}</b></button><div class="rf-product-body" id="rfProductBody"><section class="rf-left-col" id="rfLeftCol" aria-label="Product visual showcase"><div class="rf-main-stage" id="rfMainStage" data-stage-mode="photo" aria-label="Primary product visual stage"><div class="rf-stage-bar"><div class="rf-stage-cluster"><div class="rf-stage-toggle" id="rfStageToggle" role="group" aria-label="Switch between product photo and 3D object"><button type="button" data-stage-mode="photo" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.5"/><path d="m21 15-4.5-4.5L7 20"/></svg><span>Photo</span></button><button type="button" data-stage-mode="3d" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12 4 7.5"/></svg><span>3D</span></button></div><div class="rf-stage-orbs"><a id="rfQuickLook" class="rf-stage-orb rf-ar-orb" rel="ar" href="#" aria-label="View in room in augmented reality" title="View in room · AR" hidden><img alt="" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">${arIcon}</a><button id="rfArButton" class="rf-stage-orb rf-ar-orb" type="button" data-rf-action="startAR" aria-label="View in room in augmented reality" title="View in room · AR">${arIcon}</button><button type="button" id="rfModelReset" class="rf-stage-orb" aria-label="Reset 3D view" title="Reset 3D view"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></button></div></div></div><div class="rf-stage-viewport" id="rfStageViewport"><div class="rf-gallery-frame" id="rfGalleryFrame"><img id="rfGalleryImage" src="${heroUrl}" width="${heroImage.w||1200}" height="${heroImage.h||900}" alt="${p.n}" loading="eager" fetchpriority="high" decoding="async"><div class="rf-lens" id="rfGalleryLens" aria-hidden="true"><canvas id="rfGalleryLensCanvas"></canvas></div><div class="rf-gallery-nav"><button type="button" id="rfGalleryPrev" aria-label="Previous product image">‹</button><button type="button" id="rfGalleryNext" aria-label="Next product image">›</button></div></div><div class="rf-3d-stage" id="dv"><img alt="" id="dvi" aria-hidden="true"><canvas id="dvc" aria-label="Interactive 3D model of ${p.n}"></canvas><span class="rf-3d-hint" id="rf3dHint">Drag to rotate · Scroll to zoom</span><div class="rf-3d-splash" id="rf3dSplash" role="status" aria-live="polite" aria-busy="false" hidden><span class="rf-3d-splash__mark">3D Studio</span><b class="rf-3d-splash__title">${p.n}</b><div class="rf-3d-splash__bar"><i id="rf3dSplashFill"></i></div><small id="rf3dSplashText">Loading 3D object · 16%</small></div><div class="rf-model-fallback" id="rfModelFallback" hidden><b>3D view unavailable</b><span>Use the product photos to explore this piece.</span></div></div></div></div><div class="rf-thumbs-panel" aria-label="Product images"><div class="rf-gallery-thumbs" id="rfGalleryThumbs" role="group" aria-label="Choose product image"></div></div></section><div class="rf-split-handle" id="rfSplitHandle" role="separator" tabindex="0" aria-orientation="vertical" aria-controls="rfLeftCol rfRightCol" aria-label="Drag to resize visual and details columns" aria-valuemin="36" aria-valuemax="76" aria-valuenow="${RF_DEFAULT_SPLIT}" title="Drag to resize · Double-click to reset"><span class="rf-split-grip" aria-hidden="true"></span></div><aside class="rf-right-col" id="rfRightCol" aria-label="Product details and buying options"><article class="rf-details-card" id="rfDetailsCard" aria-label="Product details and specifications"></article><section class="rf-buy-dock" id="rfBuyDock" data-product-id="${p.id}" data-variant-id="${v0.id}" aria-label="Buying options">${p.v.length>1?`<div class="rf-opt-group"><div class="rf-opt-label"><span>Size</span><b id="rfSizeVal">${v0.l}</b></div><div class="rf-variant-row" role="group" aria-label="Choose size">${p.v.map((x,j)=>`<button type="button" class="${j===cv_?"on":""}" data-variant-id="${x.id}" aria-pressed="${j===cv_}" data-rf-action="selV" data-rf-variant="${j}">${x.l}</button>`).join("")}</div></div>`:""}<div class="rf-qty-row"><div class="rf-qty" aria-label="Quantity"><button type="button" data-rf-action="qty" data-rf-delta="-1" aria-label="Decrease quantity">−</button><b id="qv">1</b><button type="button" data-rf-action="qty" data-rf-delta="1" aria-label="Increase quantity">+</button></div><span class="rf-action-total" id="rfActionTotal" aria-live="polite">${fmt(v0.p)}</span></div><div class="rf-dock-actions"><button class="btn acc" id="rfAddToCart" type="button"${inStock?"":" disabled"} data-rf-action="add" data-rf-index="${i}" data-rf-current="true">${inStock?"Add to cart":"Out of stock"}</button><button class="btn rf-buy-now" id="rfBuyNow" type="button"${inStock?"":" disabled"} data-rf-action="buyNow" data-rf-index="${i}" data-rf-current="true">View cart</button><button class="rf-save-btn${saved?" on":""}" id="rfSaveBtn" type="button" aria-label="Save piece" aria-pressed="${saved}"><svg viewBox="0 0 24 24" fill="${saved?"currentColor":"none"}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4-7 4V5a1 1 0 0 1 1-1z"/></svg></button></div><button class="rf-custom-pdp" type="button" data-rf-action="openCustomConsultation" data-rf-product="${p.id}"><span aria-hidden="true">↗</span>Talk to our team about a custom version of this piece.</button></section></aside></div></div>`;renderProductDetails(p,i);updateProductAR();Object.assign(ov.style,{top:from.top+"px",left:from.left+"px",width:from.width+"px",height:from.height+"px"});ov.classList.add("show");if(ov.setAttribute)ov.setAttribute("aria-hidden","false");ov.offsetWidth;ov.classList.add("full");Object.assign(ov.style,{top:"0px",left:"0px",width:"100%",height:"100%"});document.body.style.overflow="hidden";requestAnimationFrame(()=>{const close=ov.querySelector&&ov.querySelector(".cl");if(close&&close.focus)close.focus()});bindProductSplit();requestAnimationFrame(()=>fitProductPhoto());$("#oc").scrollTop=0;$("#rfProductBody").scrollTop=0;$("#rfDetailsCard").scrollTop=0;$("#rfMainStage").addEventListener("wheel",e=>{if(rfStageMode==="photo"&&innerWidth>=860){const card=$("#rfDetailsCard");if(card&&card.scrollHeight>card.clientHeight){e.preventDefault();card.scrollTop+=e.deltaY}}},{passive:false});$("#rfStageToggle").onclick=e=>{const b=e.target.closest("button[data-stage-mode]");if(!b)return;const target=b.dataset.stageMode===rfStageMode?(rfStageMode==="photo"?"3d":"photo"):b.dataset.stageMode;setStageMode(target)}}
function buyNow(i,vi,q){add(i,vi,q);openCheckout()}
function closeO(instant,suppressFocus){cancelProductClose();if(!ov.classList.contains("full")&&!ov.classList.contains("show"))return;if(arSession)arSession.end();rf3dReqId++;if(rfSplitRO){rfSplitRO.disconnect();rfSplitRO=null}ov.classList.remove("full");if(ov.setAttribute)ov.setAttribute("aria-hidden","true");document.body.style.overflow="";if(pv){pv.kill();pv=null}const returnFocus=productFocusReturn;productFocusReturn=null;if(!suppressFocus)restoreFocus(returnFocus);if(instant){ov.classList.remove("show");return}if(from&&from.width)Object.assign(ov.style,{top:from.top+"px",left:from.left+"px",width:from.width+"px",height:from.height+"px"});else Object.assign(ov.style,{top:innerHeight/2+"px",left:innerWidth/2+"px",width:"0px",height:"0px"});productCloseTimer=setTimeout(()=>{productCloseTimer=null;ov.classList.remove("show")},900)}
function selV(j){cv_=j;const v=cp.v[j],files=modelVariant(cp.id,j),sv=$("#rfSizeVal"),hd=$("#rfHeadDim"),dock=$("#rfBuyDock"),addBtn=$("#rfAddToCart"),buyBtn=$("#rfBuyNow"),avail=v.inStock!==false;if(sv)sv.textContent=v.l;if(hd)hd.textContent=v.z;if(dock&&dock.dataset)dock.dataset.variantId=v.id;if(addBtn){addBtn.disabled=!avail;addBtn.textContent=avail?"Add to cart":"Out of stock"}if(buyBtn)buyBtn.disabled=!avail;document.querySelectorAll(".rf-variant-row button").forEach((b,k)=>{b.classList.toggle("on",k===j);b.setAttribute("aria-pressed",String(k===j))});$("#rfDetailPrice").textContent=fmt(v.p);$("#rfDimension").textContent=v.z;qty(0);updateProductAR();if(typeof updateProductStats==="function")updateProductStats();if(typeof rfStageMode!=="undefined"&&rfStageMode==="3d"&&typeof loadProduct3D==="function"){loadProduct3D(true)}else if(pv){if(typeof rfLoaded3dKey!=="undefined")rfLoaded3dKey="";pv.show(cp.id,0,variantScaleX(cp,j,files),{ay:cp.ay,modelFile:files&&files.glb}).then(ok=>{if(ok&&typeof rfLoaded3dKey!=="undefined")rfLoaded3dKey=cp.id+":"+j;$("#rfModelFallback").hidden=!!ok}).catch(()=>$("#rfModelFallback").hidden=false)}}
function startAR(){const files=modelVariant(cp.id,cv_);if(!files){toast("AR is not available for this product.");return}const android=/Android/i.test(navigator.userAgent);if(!navigator.xr){if(android){const file=new URL(files.glb,location.href).href;location.href="intent://arvr.google.com/scene-viewer/1.0?file="+encodeURIComponent(file)+"&mode=ar_only&resizable=false&title="+encodeURIComponent(cp.n)+"#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url="+encodeURIComponent(location.href)+";end;"}else toast("AR requires a supported phone browser. Try Safari on iPhone or Chrome on Android.");return}ensureThree().then(()=>requestAR(files)).catch(e=>{if(android){const file=new URL(files.glb,location.href).href;location.href="intent://arvr.google.com/scene-viewer/1.0?file="+encodeURIComponent(file)+"&mode=ar_only&resizable=false&title="+encodeURIComponent(cp.n)+"#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url="+encodeURIComponent(location.href)+";end;"}else toast(e&&e.message?e.message:"Could not start AR. Check camera permission and try again.")})}
const RF_HAS_QUICKLOOK=(()=>{try{return document.createElement("a").relList.supports("ar")}catch(e){return false}})();
let arRenderer=null,arScene=null,arCamera=null,arRoot=null,arReticle=null,arHitSource=null,arSession=null;
function initAR(){if(arRenderer)return;arRenderer=new T.WebGLRenderer({canvas:$("#rfArCanvas"),antialias:true,alpha:true,powerPreference:"high-performance"});arRenderer.setPixelRatio(Math.min(devicePixelRatio||1,1.65));arRenderer.setSize(innerWidth,innerHeight);arRenderer.xr.enabled=true;arScene=new T.Scene();arCamera=new T.PerspectiveCamera(60,innerWidth/innerHeight,.01,50);arScene.add(new T.HemisphereLight(0xfffbf3,0x59677a,.62));const key=new T.DirectionalLight(0xffecd8,1.55);key.position.set(3,5,4);arScene.add(key);arRoot=new T.Group();arScene.add(arRoot);arReticle=new T.Mesh(new T.RingGeometry(.07,.095,32).rotateX(-Math.PI/2),new T.MeshBasicMaterial({color:0xffffff}));arReticle.matrixAutoUpdate=false;arReticle.visible=false;arScene.add(arReticle)}
async function requestAR(files){const model=await getModel(cp.id,files.glb);const session=await navigator.xr.requestSession("immersive-ar",{requiredFeatures:["hit-test"],optionalFeatures:["dom-overlay"],domOverlay:{root:$("#rfXrHud")}});try{initAR();while(arRoot.children.length)arRoot.remove(arRoot.children[0]);const placedModel=model.clone(true),shadow=placedModel.getObjectByName("blob");if(shadow)shadow.removeFromParent();arRoot.add(placedModel);arRoot.scale.set(variantScaleX(cp,cv_,files),1,1);arRoot.position.set(0,0,0);arRoot.visible=false;if(pv)pv.on=0;arSession=session;$("#rfXrHud").hidden=false;document.body.classList.add("rf-ar-mode");arRenderer.xr.setReferenceSpaceType("local");await arRenderer.xr.setSession(session);arHitSource=await session.requestHitTestSource({space:await session.requestReferenceSpace("viewer")});session.addEventListener("select",()=>{if(arReticle.visible){arRoot.position.setFromMatrixPosition(arReticle.matrix);arRoot.position.y+=model.userData.hh;arRoot.visible=true}});session.addEventListener("end",endAR,{once:true});arRenderer.setAnimationLoop((time,frame)=>{if(frame&&arHitSource){const hits=frame.getHitTestResults(arHitSource);if(hits.length){const pose=hits[0].getPose(arRenderer.xr.getReferenceSpace());arReticle.visible=true;arReticle.matrix.fromArray(pose.transform.matrix)}else arReticle.visible=false}arRenderer.render(arScene,arCamera)});$("#rfArToast").textContent="Move your phone to find the floor, then tap to place."}catch(e){session.end();throw e}}
$("#rfArExit").addEventListener("click",()=>{if(arSession)arSession.end()});
function endAR(){if(arHitSource&&arHitSource.cancel)arHitSource.cancel();arHitSource=null;if(arReticle)arReticle.visible=false;if(arRoot)arRoot.visible=false;if(arRenderer)arRenderer.setAnimationLoop(null);arSession=null;document.body.classList.remove("rf-ar-mode");$("#rfXrHud").hidden=true;if(pv&&rfStageMode==="3d")pv.on=1}
function qty(d){cq=Math.max(1,Math.min(20,cq+d));$("#qv").textContent=cq;$("#rfActionTotal").textContent=fmt(cp.v[cv_].p*cq)}
/* search + nav */
const RF_CATEGORIES=[
 {handle:"right-beds",label:"RIGHT BEDS",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18V7m0 8h18v3M3 11h18v4M7 11V8a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3m0 0V9a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/></svg>'},
 {handle:"right-tables",label:"RIGHT DINING SETS",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8h18M5 8l1 5h12l1-5M8 13v7m8-7v7M4 20h16M7 5v3m10-3v3"/></svg>'},
 {handle:"right-chairs",label:"RIGHT CHAIRS",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v7a2 2 0 0 0 2 2h8M7 11h12v5H7zM9 16v4m8-4v4M5 20h16"/></svg>'},
 {handle:"right-couches",label:"RIGHT SOFAS",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12V9a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M4 11a2 2 0 0 0-2 2v5h20v-5a2 2 0 0 0-2-2M5 18v3m14-3v3M7 11v4m10-4v4"/></svg>'},
 {handle:"right-wardrobes",label:"RIGHT WARDROBES",icon:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3h16v18H4zM12 3v18M9 11v2m6-2v2M2 21h20"/></svg>'}
];
function categoryMenuMarkup(){return RF_CATEGORIES.map(c=>`<a class="rf-menu__item" href="#shop" role="menuitem" data-collection="${c.handle}">${c.icon||""}<span>${c.label}</span></a>`).join("")}
function productsForCollection(handle){return ITEMS.filter(p=>Array.isArray(p.collections)&&p.collections.includes(handle))}
document.querySelectorAll("[data-rf-menu-panel]").forEach(panel=>panel.innerHTML=categoryMenuMarkup());
const RF_CATEGORY_MENUS=[...document.querySelectorAll("[data-rf-menu]")];
function closeCategoryMenus(returnFocus=false){let opened=null;RF_CATEGORY_MENUS.forEach(menu=>{if(menu.classList.contains("is-open"))opened=menu;menu.classList.remove("is-open");menu.querySelector("[data-rf-menu-trigger]").setAttribute("aria-expanded","false")});if(returnFocus&&opened)opened.querySelector("[data-rf-menu-trigger]").focus()}
RF_CATEGORY_MENUS.forEach(menu=>menu.querySelector("[data-rf-menu-trigger]").addEventListener("click",()=>{const willOpen=!menu.classList.contains("is-open");closeCategoryMenus();if(willOpen){if(activeSearch)closeS();menu.classList.add("is-open");menu.querySelector("[data-rf-menu-trigger]").setAttribute("aria-expanded","true")}}));
$$("[data-rf-mob-toggle]").forEach(btn=>btn.addEventListener("click",e=>{e.stopPropagation();const host=btn.closest("#nav,.ht");if(!host)return;const willOpen=!host.classList.contains("mob-open");closeMobNav();closeCategoryMenus();if(willOpen){if(activeSearch)closeS();host.classList.add("mob-open");btn.setAttribute("aria-expanded","true")}}));
document.addEventListener("click",e=>{if(!e.target.closest("[data-rf-menu]"))closeCategoryMenus();if(!e.target.closest("#nav,.ht"))closeMobNav()});
document.addEventListener("click",e=>{const item=e.target.closest("[data-collection]");if(!item)return;e.preventDefault();closeCategoryMenus();closeMobNav();openC(item.dataset.collection)});
addEventListener("resize",()=>{if(innerWidth>820)closeMobNav()});
const nav=$("#nav");let navT=0,navUp=0;
const SBX=[["#sb","#sin","#sbtn"],["#sb2","#sin2","#sbtn2"]].map(a=>({sb:$(a[0]),inp:$(a[1]),btn:$(a[2])}));
const searchResults=$("#searchResults");document.body.appendChild(searchResults);
let searchQuery="",activeSearch=null;
function normalizeSearchText(s){return String(s||"").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g,"").replace(/[أإآٱ]/g,"ا").replace(/ة/g,"ه").replace(/ى/g,"ي").replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-1632)).replace(/[^\p{L}\p{N}\s]+/gu," ").replace(/\s+/g," ").trim()}
function productSearchTags(p){const src=(typeof RF_PRODUCT_TAGS!=="undefined"&&RF_PRODUCT_TAGS)||(typeof window!=="undefined"&&window.RF_PRODUCT_TAGS)||null,list=src&&Array.isArray(src.products)?src.products:[],entry=list.find(x=>x.id===p.id)||(src&&src[p.id])||p.tags||null,t=entry&&(entry.tags||entry);return t?[].concat(t.en||[],t.ar||[]):[]}
function matchingProducts(term){const qn=normalizeSearchText(term);if(!qn)return ITEMS.slice();const toks=qn.split(" ");return ITEMS.map((p,idx)=>{const nm=normalizeSearchText(p.n),cg=normalizeSearchText((p.c||"")+" "+(p.g||"")),tags=productSearchTags(p).map(normalizeSearchText).filter(Boolean),meta=normalizeSearchText((p.f||"")+" "+(p.m||"")),hay=[nm,cg,...tags,meta].join(" ");if(!toks.every(tk=>hay.includes(tk)))return null;let sc=0;for(const tk of toks){if(nm===tk||nm.startsWith(tk))sc+=40;else if(nm.includes(tk))sc+=28;else if(cg.split(" ").includes(tk)||tags.includes(tk))sc+=22;else if(cg.includes(tk)||tags.some(t=>t.startsWith(tk)||t.includes(" "+tk)))sc+=15;else if(tags.some(t=>t.includes(tk)))sc+=10;else sc+=4}return{p,sc,idx}}).filter(Boolean).sort((a,b)=>b.sc-a.sc||a.idx-b.idx).map(x=>x.p)}
function searchResultMarkup(m){return (m.length?`<p class="rc" role="status">${m.length} pieces</p>`:"")+(m.length?m.map(p=>`<button type="button" data-rf-action="openP" data-rf-index="${IX[p.id]}"><div class="rt">${img(p)}</div><div>${p.n}<small>${p.c} · ${fmt(p.p)}</small></div></button>`).join(""):`<p class="search-empty" role="status">No results</p>`)}
function q(v){searchQuery=v;const html=searchResultMarkup(matchingProducts(searchQuery));SBX.forEach(x=>{x.inp.value=searchQuery});searchResults.innerHTML=html;applyPublicStyles(searchResults);searchResults.classList.toggle("show",!!activeSearch);searchResults.setAttribute("aria-hidden",String(!activeSearch))}
function navS(){const y=scrollY,h=innerHeight,so=activeSearch===SBX[0],cop=typeof COP!=="undefined"&&COP,want=!cop&&(so||ALLP||(navUp?y>h*.42:y>h*.62));if(want===!!navUp)return;navUp=want?1:0;clearTimeout(navT);
 if(want){const ht=typeof $==="function"&&$(".ht");if(ht)ht.classList.remove("mob-open");nav.classList.add("show");navT=setTimeout(()=>nav.classList.add("rdy"),2100)}else{nav.classList.remove("mob-open","rdy");void nav.offsetWidth;nav.classList.remove("show")}}
function closeS(){document.body.classList.remove("sopen");activeSearch=null;searchQuery="";SBX.forEach(x=>x.sb.classList.remove("open"));q("");navS()}
function openSB(x){closeCategoryMenus();if(typeof closeMobNav==="function")closeMobNav();SBX.forEach(o=>o.sb.classList.toggle("open",o===x));activeSearch=x;document.body.classList.add("sopen");q(searchQuery);setTimeout(()=>x.inp.focus(),250);navS()}
function openSearch(){openSB(navUp?SBX[0]:SBX[1])}
SBX.forEach(x=>{x.btn.onclick=()=>activeSearch===x?closeS():openSB(x);x.inp.oninput=()=>q(x.inp.value)});
document.addEventListener("pointerdown",e=>{if(!e.target.closest(".sw2,.rs")&&activeSearch)closeS()});
addEventListener("scroll",navS,{passive:true});
function syncRoute(){if(location.hash==="#checkout"){if(!COP)openCheckout({fromHistory:true})}else{if(COP)closeCheckout(null,{fromHistory:true});if(location.hash==="#all"&&!ALLP)swapAll(1);else if(location.hash!=="#all"&&ALLP)closeC()}}
addEventListener("popstate",syncRoute);addEventListener("hashchange",syncRoute);
addEventListener("keydown",e=>{if(e.key=="Escape"){const policyDialog=$("#rfPolicyDialog");if(policyDialog&&policyDialog.open){e.preventDefault();closePolicyDialog();return}const menuOpen=document.querySelector("[data-rf-menu].is-open"),mobOpen=document.querySelector("#nav.mob-open,.ht.mob-open"),o=ov.classList.contains("full"),dOpen=$("#dr").classList.contains("show");closeO();closeD();closeS();closeCategoryMenus(!!menuOpen);closeMobNav();if(!o&&!dOpen&&!menuOpen&&!mobOpen){if(COP)closeCheckout("#shop");else closeC()}}if(!ov.classList.contains("full")&&!COP&&window.__RF_INTRO&&!(e.target&&e.target.closest&&e.target.closest("input,textarea,select"))){if(e.key=="ArrowRight")window.__RF_INTRO.nudge(1);if(e.key=="ArrowLeft")window.__RF_INTRO.nudge(-1)}});
function toast(t){const e=$("#toast");e.textContent=t;e.classList.add("show");clearTimeout(e.t);e.t=setTimeout(()=>e.classList.remove("show"),2300)}
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add("in");io.unobserve(e.target)}}),{threshold:.05,rootMargin:"120px 0px"});
function rv(){requestAnimationFrame(()=>$$(".rv:not(.in)").forEach(e=>{const r=e.getBoundingClientRect();if(r.top<innerHeight*1.15&&r.bottom>-80)e.classList.add("in");else io.observe(e)}))}
$$(".wc").forEach(c=>c.addEventListener("pointermove",e=>{const r=c.getBoundingClientRect();c.style.setProperty("--mx",e.clientX-r.left+"px");c.style.setProperty("--my",e.clientY-r.top+"px")}));
function waitImageReady(im){if(!im)return Promise.resolve();if(typeof im.addEventListener!=="function")return Promise.resolve();const loaded=im.complete&&im.naturalWidth>0?Promise.resolve():new Promise(r=>{const done=()=>{im.removeEventListener("load",done);im.removeEventListener("error",done);r()};im.addEventListener("load",done,{once:true});im.addEventListener("error",done,{once:true})});return loaded.then(()=>typeof im.decode==="function"?im.decode().catch(()=>{}):undefined)}
/* The landing splash never uses a time escape: the chosen hero has decoded before it can reveal. */
function waitCriticalVisuals(){const introReady=window.__RF_INTRO&&typeof window.__RF_INTRO.whenHeroReady==="function"?window.__RF_INTRO.whenHeroReady():Promise.resolve(),brandImgs=$$("#splash .rf-brand-img,.ht .rf-brand-img");const waits=[introReady,...brandImgs.map(waitImageReady)],total=Math.max(1,waits.length);let done=0;return Promise.all(waits.map(p=>Promise.resolve(p).then(()=>{done++;if(!spDone)sp(24+done/total*68)})))}
grid();rc();rv();syncRoute();
if(!spDone)(async()=>{sp(24);await waitCriticalVisuals();sp(96);hideSplash();const idle=window.requestIdleCallback||((fn)=>setTimeout(fn,160));idle(()=>{if(window.__RF_INTRO)window.__RF_INTRO.warmPool()})})();
