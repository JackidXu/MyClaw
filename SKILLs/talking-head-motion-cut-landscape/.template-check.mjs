
(function(){
  const stage=document.getElementById('stage');
  const css=getComputedStyle(document.documentElement);
  const tokens=['--c-bg','--c-surface','--c-surface-soft','--c-text','--c-text-dim','--c-primary','--c-accent','--c-line','--c-shadow','--c-glow','--c-code','--c-code-text','--c-subtitle-bg','--c-subtitle-text','--c-on-accent','--font-title','--font-body','--font-mono','--person-x','--person-y','--person-w','--person-h','--person-radius','--person-object-x','--info-x','--info-y','--info-w','--info-h','--title-size','--title-leading','--meta-size','--body-size','--subtitle-size','--subtitle-leading','--panel-radius','--subtitle-x','--subtitle-y','--subtitle-w','--subtitle-h','--subtitle-fullscreen-x','--subtitle-fullscreen-y','--subtitle-fullscreen-w'];
  const missing=tokens.filter(k=>!css.getPropertyValue(k).trim());
  if(missing.length){stage.dataset.styleError=missing.join(',');throw new Error('口播动效剪辑横屏版 · 参考主题未完整填写：'+missing.join(','));}
  stage.dataset.styleApplied='true';
  const D=parseFloat(stage.dataset.duration);
  const tl=gsap.timeline({paused:true});
  const H=id=>'.card-host[data-card-id="'+id+'"]';
  const Q=id=>'.card[data-card-id="'+id+'"] ';
  function out(id,s,d){tl.to(H(id),{opacity:0,duration:.25,ease:'power2.in'},s+d-.25);tl.set(H(id),{visibility:'hidden'},s+d);}
  function flow(s,d){
    tl.set(H('flow-demo'),{visibility:'visible'},s);
    tl.fromTo(H('flow-demo'),{opacity:0,y:22},{opacity:1,y:0,duration:.5,ease:'power3.out'},s);
    tl.fromTo(Q('flow-demo')+'#flow-title',{opacity:0,y:12},{opacity:1,y:0,duration:.4,ease:'power2.out'},s+.15);
    tl.fromTo(Q('flow-demo')+'#flow-line',{strokeDashoffset:1},{strokeDashoffset:0,duration:1,ease:'sine.inOut'},s+.25);
    tl.fromTo([Q('flow-demo')+'#node-1',Q('flow-demo')+'#node-2',Q('flow-demo')+'#node-3'],{opacity:0,y:20,scale:.94},{opacity:1,y:0,scale:1,duration:.45,stagger:.35,ease:'back.out(1.6)'},s+.55);
    tl.fromTo(Q('flow-demo')+'#flow-caption',{opacity:0,x:-12},{opacity:1,x:0,duration:.35,ease:'power2.out'},s+1.5);
    tl.to([Q('flow-demo')+'#node-1',Q('flow-demo')+'#node-2',Q('flow-demo')+'#node-3'],{y:-4,duration:2,repeat:-1,yoyo:true,ease:'sine.inOut',stagger:.2},s+1.7);
    out('flow-demo',s,d);
  }
  function media(s,d){
    tl.set(H('media-demo'),{visibility:'visible'},s);
    tl.fromTo(H('media-demo'),{opacity:0,scale:.97},{opacity:1,scale:1,duration:.5,ease:'power3.out'},s);
    tl.fromTo(Q('media-demo')+'#evidence',{opacity:0,scale:1.04},{opacity:1,scale:1,duration:.7,ease:'sine.out'},s+.1);
    tl.fromTo(Q('media-demo')+'#media-tag',{opacity:0,y:-12},{opacity:1,y:0,duration:.4,ease:'back.out(1.5)'},s+.5);
    tl.to(Q('media-demo')+'#media-tag',{y:-3,duration:2.2,repeat:-1,yoyo:true,ease:'sine.inOut'},s+1);
    out('media-demo',s,d);
  }
  flow(0,6); media(6,6);
  const rails=[['r1',0,3],['r2',3,3]];
  rails.forEach(([id,s,d])=>{tl.set(H(id),{visibility:'visible'},s);tl.fromTo(H(id),{opacity:0,y:8},{opacity:1,y:0,duration:.2,ease:'power2.out'},s);tl.to(H(id),{opacity:0,duration:.18,ease:'power2.in'},s+d-.18);tl.set(H(id),{visibility:'hidden'},s+d);});
  /* 人物窗使用 transform 进入全屏，render.js 因而进入全 DOM 模式，保留真实裁切。 */
  window.landscapePresenter(tl,D);
  /* 示例：结尾进入全屏。可按语义安排多次 fullscreen→split 往返。
  tl.set(H('finale'),{visibility:'visible'},12);
  tl.fromTo(H('finale'),{opacity:0,y:18},{opacity:1,y:0,duration:.45,ease:'power3.out'},12.3);
  tl.fromTo(Q('finale')+'p',{opacity:0,y:10},{opacity:1,y:0,duration:.4,ease:'sine.out'},12.7);
  out('finale',12,3);
  */
  window.__timelines=window.__timelines||{};
  window.__timelines['talking-head-motion-cut-landscape']=tl;
})();
