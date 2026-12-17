/* 口播动效剪辑横屏版组件动画运行时。Load after GSAP, before composition-specific scenes. */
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
  const continuous = (tl, id, list, start) => {
    tl.to(ids(id, list), { y: -4, duration: 2.4, repeat: -1, yoyo: true, stagger: 0.18, ease: 'sine.inOut' }, start);
  };
  window.landscapeMotion = {
    steps(tl, id, s, d) {
      enter(tl, id, s, d);
      const targets = [Q(id) + '#step-a', Q(id) + '#step-b', Q(id) + '#step-c'];
      tl.fromTo(Q(id) + '.panel-title', { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.35, ease: 'power2.out' }, s + 0.1);
      tl.fromTo(targets, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.45, stagger: 0.38, ease: 'back.out(1.4)' }, s + 0.3);
      tl.fromTo(ids(id, ['.step-number']), { scale: 0.65 }, { scale: 1, duration: 0.35, stagger: 0.38, ease: 'back.out(1.8)' }, s + 0.4);
      tl.fromTo(ids(id, ['small']), { opacity: 0 }, { opacity: 1, duration: 0.3, stagger: 0.38, ease: 'sine.out' }, s + 0.5);
      /* 项目按口播追加 is-active/is-done/is-locked 状态，不能让完成后的步骤只漂浮。 */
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

/* 双画面层保证原片宽高比：全屏与右侧窗可交叉淡化，但绝不非等比拉伸。 */
window.landscapePresenter = function (tl, duration) {
  const wrap = document.getElementById('video-wrap');
  const full = document.getElementById('fullscreen-video');
  if (!wrap || !full) throw new Error('口播动效剪辑横屏版：缺少双画面真人层');
  const setMode = (mode) => { document.getElementById('stage').dataset.presenterMode = mode; };
  setMode('split');
  gsap.set(full, { opacity: 0 });
  /* 渲染器识别到 #video-wrap 动画后启用全 DOM，逐帧同步两个真人画面。 */
  tl.fromTo(wrap, { opacity: 1 }, { opacity: 0.999, duration: Math.max(0.01, duration), ease: 'none' }, 0);
  window.landscapeFullscreen = function (start, transition, mode) {
    const fullscreen = mode !== 'split';
    tl.call(setMode, [fullscreen ? 'fullscreen' : 'split'], start + transition * 0.5);
    tl.to(full, { opacity: fullscreen ? 1 : 0, duration: transition, ease: 'sine.inOut' }, start);
    tl.to(wrap, { opacity: fullscreen ? 0 : 1, duration: transition, ease: 'sine.inOut' }, start);
  };
  /* data-presenter-mode 只改变字幕位置与舞台透明度，不切换 display。 */
};
