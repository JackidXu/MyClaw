/* V5 reference component animation runtime. Kept for compatibility with retained V5 motion recipes. */
(function () {
  const Q = (id) => '.card[data-card-id="' + id + '"] ';
  const H = (id) => '.card-host[data-card-id="' + id + '"]';
  const enter = (tl, id, start, duration) => {
    tl.set(H(id), { visibility: 'visible' }, start);
    tl.fromTo(H(id), { opacity: 0, y: 20, scale: 0.985 }, { opacity: 1, y: 0, scale: 1, duration: 0.5, ease: 'power3.out' }, start);
    tl.to(H(id), { opacity: 0, y: -8, duration: 0.25, ease: 'power2.in' }, start + duration - 0.25);
    tl.set(H(id), { visibility: 'hidden' }, start + duration);
  };
  const ids = (id, list) => list.map((x) => Q(id) + x);
  window.v5Motion = {
    steps(tl, id, s, d) {
      enter(tl, id, s, d);
      const targets = [Q(id) + '#step-a', Q(id) + '#step-b', Q(id) + '#step-c'];
      tl.fromTo(Q(id) + '.panel-title', { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.35, ease: 'power2.out' }, s + 0.1);
      tl.fromTo(targets, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.45, stagger: 0.38, ease: 'back.out(1.4)' }, s + 0.3);
      tl.fromTo(ids(id, ['.step-number']), { scale: 0.65 }, { scale: 1, duration: 0.35, stagger: 0.38, ease: 'back.out(1.8)' }, s + 0.4);
      tl.fromTo(ids(id, ['small']), { opacity: 0 }, { opacity: 1, duration: 0.3, stagger: 0.38, ease: 'sine.out' }, s + 0.5);
    },
    code(tl, id, s, d) {
      enter(tl, id, s, d);
      tl.fromTo(Q(id) + '#code-top', { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out' }, s + 0.15);
      tl.fromTo(Q(id) + '#code-command', { opacity: 0, clipPath: 'inset(0 100% 0 0)' }, { opacity: 1, clipPath: 'inset(0 0% 0 0)', duration: 0.65, ease: 'power1.inOut' }, s + 0.4);
      tl.fromTo(Q(id) + '#code-output', { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.45, ease: 'sine.out' }, s + 1.05);
      tl.fromTo(Q(id) + '#code-state', { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(1.5)' }, s + 1.4);
      tl.to(Q(id) + '.code-dot', { opacity: 0.55, duration: 1.4, repeat: -1, yoyo: true, stagger: 0.16, ease: 'sine.inOut' }, s + 1.6);
    },
    transform(tl, id, s, d) {
      enter(tl, id, s, d);
      tl.fromTo(Q(id) + '.panel-title', { opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out' }, s + 0.15);
      tl.fromTo(Q(id) + '#transform-before .transform-item', { opacity: 0, x: -28 }, { opacity: 1, x: 0, duration: 0.45, stagger: 0.15, ease: 'power3.out' }, s + 0.35);
      tl.fromTo(Q(id) + '#transform-arrow', { opacity: 0, scale: 0.3, rotation: -30 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.5, ease: 'back.out(1.8)' }, s + 0.8);
      tl.fromTo(Q(id) + '#transform-after .transform-item', { opacity: 0, x: 28 }, { opacity: 1, x: 0, duration: 0.45, stagger: 0.15, ease: 'power3.out' }, s + 1.05);
      tl.to(Q(id) + '#transform-arrow', { x: 5, duration: 1.5, repeat: -1, yoyo: true, ease: 'sine.inOut' }, s + 1.6);
    },
    focus(tl, id, s, d) {
      enter(tl, id, s, d);
      tl.fromTo(Q(id) + '#focus-word', { opacity: 0, y: 30, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.65, ease: 'back.out(1.4)' }, s + 0.2);
      tl.fromTo(Q(id) + '#focus-rule', { scaleX: 0 }, { scaleX: 1, duration: 0.7, ease: 'sine.inOut' }, s + 0.45);
      tl.fromTo(Q(id) + '#focus-detail', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' }, s + 0.85);
      tl.to(Q(id) + '#focus-rule', { scaleX: 0.86, duration: 2.5, repeat: -1, yoyo: true, ease: 'sine.inOut' }, s + 1.3);
    },
    compare(tl, id, s, d) {
      enter(tl, id, s, d);
      tl.fromTo(Q(id) + '.panel-title', { opacity: 0, y: -14 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out' }, s + 0.1);
      tl.fromTo(Q(id) + '#compare-a', { opacity: 0, x: -30, rotateY: 8 }, { opacity: 1, x: 0, rotateY: 0, duration: 0.55, ease: 'power3.out' }, s + 0.3);
      tl.fromTo(Q(id) + '#compare-b', { opacity: 0, x: 30, rotateY: -8 }, { opacity: 1, x: 0, rotateY: 0, duration: 0.55, ease: 'power3.out' }, s + 0.5);
      tl.fromTo(ids(id, ['li']), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.12, ease: 'sine.out' }, s + 0.9);
      tl.fromTo(ids(id, ['h3']), { color: 'var(--c-text)' }, { color: 'var(--c-info)', duration: 0.4, stagger: 0.2, ease: 'sine.out' }, s + 1.4);
    },
    interface(tl, id, s, d) {
      enter(tl, id, s, d);
      tl.fromTo(Q(id) + '.app-nav', { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power3.out' }, s + 0.2);
      tl.fromTo(Q(id) + '.app-main', { opacity: 0, x: 20 }, { opacity: 1, x: 0, duration: 0.45, ease: 'power3.out' }, s + 0.3);
      tl.fromTo(Q(id) + '.app-nav-item', { opacity: 0, x: -10 }, { opacity: 1, x: 0, duration: 0.3, stagger: 0.12, ease: 'sine.out' }, s + 0.55);
      tl.fromTo(Q(id) + '.app-record', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.3, ease: 'back.out(1.3)' }, s + 0.8);
      tl.to(Q(id) + '.app-status', { opacity: 0.6, duration: 1.5, repeat: -1, yoyo: true, stagger: 0.2, ease: 'sine.inOut' }, s + 1.5);
    }
  };
})();

/* V6 vertical reference components. Load after GSAP and before project-specific scenes. */
(function () {
  const Q = (id) => '.card[data-card-id="' + id + '"] ';
  const H = (id) => '.card-host[data-card-id="' + id + '"]';
  const all = (id, selector) => Q(id) + selector;
  const enter = (tl, id, s, d) => {
    if (!(d > 0) || s < 0) throw new Error('V6 场景需要非负开始时间和正时长: ' + id);
    tl.set(H(id), { visibility: 'visible' }, s);
    tl.fromTo(H(id), { opacity: 0, scale: 0.985 }, { opacity: 1, scale: 1, duration: Math.min(.42, d * .18), ease: 'power3.out' }, s);
    tl.to(H(id), { opacity: 0, scale: .995, duration: Math.min(.26, d * .12), ease: 'power2.in' }, s + d - Math.min(.26, d * .12));
    tl.set(H(id), { visibility: 'hidden' }, s + d);
  };
  const reveal = (tl, id, selector, s, from, to) => {
    tl.fromTo(all(id, selector), Object.assign({ opacity: 0 }, from), Object.assign({ opacity: 1 }, to), s);
  };
  const stagger = (tl, id, selector, s, from, to) => {
    tl.fromTo(all(id, selector), Object.assign({ opacity: 0 }, from), Object.assign({ opacity: 1, stagger: .16 }, to), s);
  };
  const finitePulse = (tl, id, selector, s, d, vars) => {
    const period = (vars && vars.duration) || 1.5;
    const repeats = Math.max(0, Math.ceil(Math.max(0, d - (s - (vars && vars.start || s))) / period) - 1);
    tl.to(all(id, selector), Object.assign({ duration: period, repeat: repeats, yoyo: true, ease: 'sine.inOut' }, vars), s);
  };
  window.v6Motion = {
    hook(tl, id, s, d) {
      enter(tl, id, s, d);
      reveal(tl,id,'.kicker',s+.08,{y:-12},{y:0,duration:.3,ease:'power2.out'});
      reveal(tl,id,'#focus-word',s+.18,{y:32,clipPath:'inset(0 0 100% 0)'},{y:0,clipPath:'inset(0 0 0% 0)',duration:.58,ease:'power3.out'});
      reveal(tl,id,'#focus-rule',s+.4,{scaleX:0},{scaleX:1,duration:.6,ease:'sine.inOut'});
      reveal(tl,id,'#focus-detail',s+.58,{y:14},{y:0,duration:.36,ease:'power2.out'});
      reveal(tl,id,'.sticker',s+.82,{scale:.65,rotation:-12},{scale:1,rotation:0,duration:.46,ease:'back.out(1.6)'});
    },
    agenda(tl, id, s, d) {
      enter(tl,id,s,d);
      stagger(tl,id,'.agenda-item',s+.18,{x:-30},{x:0,duration:.42,ease:'power3.out'});
      stagger(tl,id,'.agenda-item b',s+.26,{scale:.65,rotation:-8},{scale:1,rotation:0,duration:.38,ease:'back.out(1.5)'});
      /* 项目按议程时刻继续推进 is-current/is-done，不能只完成一次入场。 */
    },
    compare(tl, id, s, d) {
      enter(tl,id,s,d);
      reveal(tl,id,'#compare-a',s+.14,{x:-38,rotateY:8},{x:0,rotateY:0,duration:.5,ease:'power3.out'});
      reveal(tl,id,'#compare-b',s+.3,{x:38,rotateY:-8},{x:0,rotateY:0,duration:.5,ease:'power3.out'});
      stagger(tl,id,'.sticker',s+.48,{scale:.7,rotation:-8},{scale:1,rotation:0,duration:.36,ease:'back.out(1.5)'});
      stagger(tl,id,'li',s+.72,{y:14},{y:0,duration:.34,ease:'sine.out'});
      reveal(tl,id,'#vs-mark',s+.48,{scale:.35,rotation:-22},{scale:1,rotation:0,duration:.46,ease:'back.out(1.7)'});
    },
    badges(tl, id, s, d) {
      enter(tl,id,s,d);
      stagger(tl,id,'.feature-badge',s+.18,{y:32,scale:.9},{y:0,scale:1,duration:.48,ease:'back.out(1.5)'});
      stagger(tl,id,'.feature-icon',s+.28,{rotation:-12,scale:.65},{rotation:0,scale:1,duration:.42,ease:'back.out(1.6)'});
      stagger(tl,id,'small',s+.6,{y:8},{y:0,duration:.28,ease:'sine.out'});
    },
    gallery(tl, id, s, d) {
      enter(tl,id,s,d);
      stagger(tl,id,'.media-frame',s+.15,{y:42,scale:.94},{y:0,scale:1,duration:.55,ease:'power3.out'});
      stagger(tl,id,'.media-tag',s+.52,{y:14},{y:0,duration:.34,ease:'back.out(1.3)'});
      stagger(tl,id,'img, .material-clip',s+.15,{scale:1.08},{scale:1,duration:.75,ease:'sine.out'});
    },
    warning(tl, id, s, d) {
      enter(tl,id,s,d);
      reveal(tl,id,'.warning-box',s+.12,{clipPath:'inset(0 0 100% 0)'},{clipPath:'inset(0 0 0% 0)',duration:.52,ease:'power3.out'});
      reveal(tl,id,'.warning-symbol',s+.35,{scale:.3,rotation:-18},{scale:1,rotation:0,duration:.4,ease:'back.out(1.7)'});
      reveal(tl,id,'#warning-detail',s+.55,{y:14},{y:0,duration:.35,ease:'power2.out'});
      reveal(tl,id,'#warning-state',s+.9,{scale:.7},{scale:1,duration:.38,ease:'back.out(1.5)'});
      finitePulse(tl,id,'.warning-symbol',s+1.3,d,{scale:1.08,duration:1.1});
    },
    tools(tl, id, s, d) {
      enter(tl,id,s,d);
      stagger(tl,id,'.tool-node',s+.16,{y:30,rotation:-3},{y:0,rotation:0,duration:.45,ease:'back.out(1.45)'});
      stagger(tl,id,'svg',s+.32,{scale:.55,rotation:-12},{scale:1,rotation:0,duration:.42,ease:'back.out(1.65)'});
      stagger(tl,id,'small',s+.64,{y:8},{y:0,duration:.3,ease:'sine.out'});
    },
    flow(tl, id, s, d) {
      enter(tl,id,s,d);
      reveal(tl,id,'#flow-title',s+.1,{x:-16},{x:0,duration:.35,ease:'power2.out'});
      reveal(tl,id,'#flow-line',s+.3,{strokeDashoffset:1},{strokeDashoffset:0,duration:Math.min(1.2,d*.25),ease:'sine.inOut'});
      stagger(tl,id,'.node',s+.42,{x:-24,scale:.96},{x:0,scale:1,duration:.42,ease:'back.out(1.4)'});
      stagger(tl,id,'.node-number',s+.55,{scale:.6},{scale:1,duration:.35,ease:'back.out(1.7)'});
      /* 项目按语义追加当前/完成节点和路径高亮。 */
    },
    choice(tl, id, s, d) {
      enter(tl,id,s,d);
      stagger(tl,id,'.choice',s+.16,{x:-28},{x:0,duration:.46,ease:'power3.out'});
      stagger(tl,id,'.condition',s+.4,{y:-10},{y:0,duration:.3,ease:'power2.out'});
      stagger(tl,id,'h3',s+.58,{scale:.92},{scale:1,duration:.36,ease:'back.out(1.5)'});
      stagger(tl,id,'p',s+.74,{y:10},{y:0,duration:.32,ease:'sine.out'});
      /* 讲到不同条件时分别更新 .is-current，不把选择做成静态双卡。 */
    },
    combine(tl, id, s, d) {
      enter(tl,id,s,d);
      reveal(tl,id,'#combine-a',s+.16,{x:-40,rotation:-3},{x:0,rotation:0,duration:.48,ease:'power3.out'});
      reveal(tl,id,'#combine-b',s+.32,{x:40,rotation:3},{x:0,rotation:0,duration:.48,ease:'power3.out'});
      stagger(tl,id,'.sticker',s+.54,{scale:.7},{scale:1,duration:.35,ease:'back.out(1.5)'});
      reveal(tl,id,'#combine-result',s+.92,{y:18,clipPath:'inset(0 50% 0 50%)'},{y:0,clipPath:'inset(0 0% 0 0%)',duration:.5,ease:'power3.out'});
    },
    summary(tl, id, s, d) {
      enter(tl,id,s,d);
      reveal(tl,id,'#summary-a',s+.12,{x:-30,rotateY:8},{x:0,rotateY:0,duration:.5,ease:'power3.out'});
      reveal(tl,id,'#summary-b',s+.26,{x:30,rotateY:-8},{x:0,rotateY:0,duration:.5,ease:'power3.out'});
      stagger(tl,id,'h3',s+.52,{y:24,clipPath:'inset(0 0 100% 0)'},{y:0,clipPath:'inset(0 0 0% 0)',duration:.5,ease:'power3.out'});
      reveal(tl,id,'#summary-note',s+.9,{y:12},{y:0,duration:.35,ease:'sine.out'});
    },
    subtitle(tl, id, s, d) {
      const fade=Math.min(.18,d*.15);
      tl.set(H(id),{visibility:'visible'},s);
      tl.fromTo(H(id),{opacity:0,y:8},{opacity:1,y:0,duration:fade,ease:'power2.out'},s);
      tl.to(H(id),{opacity:0,duration:fade,ease:'power2.in'},s+d-fade);
      tl.set(H(id),{visibility:'hidden'},s+d);
    },
    steps(tl,id,s,d) { window.v5Motion.steps(tl,id,s,d); },
    code(tl,id,s,d) { window.v5Motion.code(tl,id,s,d); },
    interface(tl,id,s,d) { window.v5Motion.interface(tl,id,s,d); }
  };
})();

/* Mandatory large-portrait opening. Invalid timelines fail before frame rendering. */
window.v6Opening = function (tl, introDuration) {
  const host=document.querySelector('.card-host[data-card-id="intro"]');
  const q=(selector)=>'.card[data-card-id="intro"] '+selector;
  if(!host) throw new Error('V6 缺少独立开场组件 intro');
  if(!(introDuration>=3 && introDuration<=4)) throw new Error('V6 独立开场必须为 3–4 秒');
  const stage=document.getElementById('stage');
  const total=parseFloat(stage.dataset.duration);
  if(stage.dataset.presenterMode!=='portrait') {
    throw new Error('V6 默认开场必须从中部大人物窗开始，不能是右上圆形人物＋信息卡');
  }
  if(!tl || typeof tl.getChildren!=='function') throw new Error('V6 开场需要有效的 GSAP timeline');
  const initialFrame=tl.time();
  tl.seek(0,false);
  if(stage.dataset.presenterMode!=='portrait' || gsap.getProperty('#portrait-wrap','opacity')<.99 || gsap.getProperty('#video-wrap','opacity')>.01) {
    tl.seek(initialFrame,false);
    throw new Error('V6 第 0 秒必须显示大人物窗，不能先显示圆形人物');
  }
  tl.seek(initialFrame,false);
  if(!(total>introDuration)) throw new Error('V6 总时长必须大于独立开场');
  if(parseFloat(host.dataset.start)!==0 || Math.abs(parseFloat(host.dataset.duration)-introDuration)>.001) {
    throw new Error('V6 intro 的 data-start/duration 必须与 introDuration 一致');
  }
  const selectors=['.kicker','#intro-question','#intro-rule','#intro-sticker'];
  const values=selectors.map((selector)=>{
    const el=document.querySelector(q(selector));
    if(!el) throw new Error('V6 开场缺少元素: '+selector);
    return {el,visibility:getComputedStyle(el).visibility};
  });
  if(values.some(({visibility})=>visibility==='hidden')) throw new Error('V6 开场元素不能预设 hidden');
  tl.set(host,{visibility:'visible'},0);
  tl.fromTo(host,{opacity:0},{opacity:1,duration:.35,ease:'power3.out'},0);
  tl.fromTo(q('.topbar'),{opacity:0,y:-12},{opacity:1,y:0,duration:.35,ease:'power2.out'},0);
  tl.fromTo(q('#intro-title'),{opacity:0,y:18,clipPath:'inset(0 0 100% 0)'},{opacity:1,y:0,clipPath:'inset(0 0 0% 0)',duration:.5,ease:'power3.out'},.08);
  tl.fromTo(q('.kicker'),{opacity:0,y:-10},{opacity:1,y:0,duration:.3,ease:'power2.out'},.15);
  tl.fromTo(q('#intro-question'),{opacity:0,y:24},{opacity:1,y:0,duration:.55,ease:'power3.out'},.3);
  tl.fromTo(q('#intro-rule'),{opacity:0,scaleX:0},{opacity:1,scaleX:1,duration:.5,ease:'sine.inOut'},.5);
  tl.fromTo(q('#intro-sticker'),{opacity:0,scale:.75},{opacity:1,scale:1,duration:.4,ease:'back.out(1.5)'},.7);
  /* No child fade-out: all opening content remains readable through introDuration. */
  tl.to(host,{opacity:0,duration:.22,ease:'power2.in'},introDuration-.22);
  tl.set(host,{visibility:'hidden'},introDuration);
  document.querySelectorAll('.card-host[data-card-id]').forEach((card)=>{
    const id=card.dataset.cardId;
    if(id==='intro' || id==='header' || id==='portrait-label' || /^r\d+$/.test(id)) return;
    if(parseFloat(card.dataset.start)<introDuration) {
      throw new Error('V6 非开场信息场景不得早于 introDuration: '+id);
    }
  });
  stage.dataset.introDuration=String(introDuration);
  stage.dataset.openingMode='portrait';
  stage.dataset.openingValidated='true';
};

/* Default opening is always portrait. The intro boundary is mandatory, not advisory. */
window.v6Presenter = function (tl, duration, options) {
  const wrap = document.getElementById('video-wrap');
  const portrait = document.getElementById('portrait-wrap');
  const stage = document.getElementById('stage');
  if (!wrap || !portrait || !stage) throw new Error('V6 缺少竖屏双形态真人层');
  if (!(duration > 0)) throw new Error('V6 需要正的成片时长');
  const opts=options||{};
  const introDuration=Number(opts.introDuration);
  if(!(introDuration>=3 && introDuration<=4)) {
    throw new Error('V6 v6Presenter 必须显式传入 3–4 秒 introDuration');
  }
  const initial=opts.initial||'portrait';
  if(initial!=='portrait' && initial!=='pip') throw new Error('V6 初始真人模式只能是 portrait 或 pip');
  if(initial!=='portrait' && opts.allowAlternateOpening!==true) {
    throw new Error('V6 默认开场必须使用大人物窗；只有用户明确要求改变开场形态时才可例外');
  }
  if(opts.allowAlternateOpening===true && opts.openingOverrideReason!=='user-requested') {
    throw new Error('V6 改变默认开场需要用户明确要求，不能由模板或参考片自行决定');
  }
  stage.dataset.presenterMode = initial;
  stage.dataset.introDuration=String(introDuration);
  gsap.set(wrap,{opacity:initial==='pip'?1:0});
  gsap.set(portrait,{opacity:initial==='portrait'?1:0});
  /* Detection target retained from V5: renderer selects full-DOM synchronized video. */
  tl.fromTo(wrap,{opacity:initial==='pip'?1:0},{opacity:initial==='pip'?.999:.001,duration,ease:'none'},0);
  window.v6Mode = function (start, transition, mode) {
    if (mode!=='pip' && mode!=='portrait') throw new Error('V6 真人模式只能是 pip 或 portrait');
    if(!Number.isFinite(start) || start<introDuration) {
      throw new Error('V6 人物形态切换不得早于 introDuration，默认开场必须全程保持大人物窗');
    }
    const t=Math.max(.01,transition||.3);
    /* attr tween is seek-reversible; do not rely on a forward-only callback. */
    tl.set(stage,{attr:{'data-presenter-mode':mode}},start+t*.45);
    tl.to(wrap,{opacity:mode==='pip'?1:0,duration:t,ease:'sine.inOut'},start);
    tl.to(portrait,{opacity:mode==='portrait'?1:0,scale:mode==='portrait'?1:.985,duration:t,ease:'sine.inOut'},start);
  };
};

/* Full-video chapter progress; never reset on individual content cards. */
window.v6Progress = function (tl, duration) {
  const line=document.getElementById('track-progress');
  const dot=document.getElementById('track-dot');
  const track=document.getElementById('chapter-track');
  if(!line || !dot || !track || !(duration>0)) throw new Error('V6 缺少章节轨道或有效总时长');
  const width=track.getBoundingClientRect().width;
  tl.fromTo(line,{scaleX:0},{scaleX:1,duration,ease:'none'},0);
  tl.fromTo(dot,{x:0},{x:width,duration,ease:'none'},0);
};
