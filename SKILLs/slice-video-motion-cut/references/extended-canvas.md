# 扩展画布（含全屏展示）实现参考

仅在用户已经指定全画布或全屏展示这类形式时加载。把对应结构追加到 composition，并按当前切片内容重新设计文案、图形、时间和布局；不改动默认六类效果的验收项。

## 画布结构

```html
<div class="card-host clip" data-card-id="cx" data-start="28.5" data-duration="6" data-track-index="4"
     style="left:0;top:0;width:1080px;height:1920px;visibility:hidden;opacity:0;">
  <div class="card" data-card-id="cx">
    <div class="cv-root">
      <div class="cv-glow" id="cx-glow"></div>
      <div class="cv-kick" id="cx-kick">SECTION · 01</div>
      <div class="cv-content" id="cx-content"><!-- 按语义设计流程、对比或素材 --></div>
    </div>
  </div>
</div>
```

```css
.cv-root{position:relative;width:100%;height:100%;overflow:hidden;color:var(--c-text);
  background:linear-gradient(165deg,var(--c-bg-deep),var(--c-bg-full-end));}
.cv-glow{position:absolute;left:50%;top:42%;width:900px;height:900px;transform:translate(-50%,-50%);
  box-shadow:0 0 90px 40px color-mix(in srgb,var(--c-primary) 18%,transparent);border-radius:50%;}
.cv-kick{position:absolute;left:64px;right:64px;top:160px;text-align:center;
  font:700 27px/1 var(--mono);letter-spacing:4px;}
.cv-content{position:absolute;left:64px;right:64px;top:300px;bottom:300px;}
```

## 时间线

```javascript
function coverIn(id,s){
  tl.set(H(id),{visibility:'visible'},s);
  tl.fromTo(H(id),{clipPath:'inset(100% 0 0 0)'},
    {clipPath:'inset(0% 0 0 0)',duration:.5,ease:'power3.inOut'},s);
}
function coverOut(id,s,d){
  tl.to(H(id),{clipPath:'inset(100% 0 0 0)',duration:.4,ease:'power3.inOut'},s+d-.4);
  tl.set(H(id),{visibility:'hidden'},s+d);
}
coverIn('cx',28.5);
tl.fromTo(Q('cx')+'#cx-kick',{opacity:0,y:12},{opacity:1,y:0,duration:.35},28.7);
tl.fromTo(Q('cx')+'#cx-content',{opacity:0,y:24},{opacity:1,y:0,duration:.5},29.0);
coverOut('cx',28.5,6);
```

## 接入检查

1. 内容、元素和数量由当前切片决定，不沿用示例文案。
2. 内部要点仍按最终 transcript 逐项出现。
3. 底部预留字幕带，字幕 rail 继续保持 DOM 最后与最顶层。
4. 素材视频继续使用 `material-clip + data-scene-start`。
5. 时长、原声和原剪辑保持不变；完成同样的 ANIM MISS、亮度、音轨与代表帧验收。
