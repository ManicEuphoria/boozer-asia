(() => {
  const box = document.getElementById("six-turns");
  const grooves = Array.from({length: 16}, (_, i) =>
    `<circle r="${41 + i * 3}" fill="none" stroke="#f4ecde" opacity="${i % 5 ? .12 : .25}"/>`
  ).join("");
  const discs = ["A", "B"].map((side, i) => `
    <div class="deck">
      <svg viewBox="-100 -100 200 200" aria-hidden="true">
        <circle r="94" fill="#211e27"/>${grooves}
        <circle r="37" fill="currentColor"/>
        <circle r="4" fill="#f7eddb"/>
        <text y="24" fill="white" text-anchor="middle" font-size="16">${side}</text>
        <path stroke="white" opacity=".4" stroke-dasharray="4 4" d="M-94 0H94"/>
        <g class="needle">
          <path d="M0 -38 V-80" stroke="white" opacity=".6"/>
          <circle cy="-80" r="8" fill="white" stroke="#231e27" stroke-width="2"/>
        </g>
      </svg>
      <div><b class="speed"></b> 圈 / 分</div>
      <div class="height"></div>
    </div>`).join("");
  const times = [0, 2.5, 5, 7.5, 10];
  box.innerHTML = `
    <style>
    #six-turns{background:var(--scrap);color:var(--ink);padding:clamp(12px,4vw,26px);border-block:2px solid;font:15px/1.6 "Space Mono","Noto Sans SC",sans-serif;--a:#076657;--b:#b83919}
    [data-theme=dark] #six-turns{--a:#6be2bb;--b:#ff8864}
    #six-turns .decks{display:flex;justify-content:space-around;text-align:center}
    #six-turns .deck{width:46%;color:var(--a)}
    #six-turns .deck + .deck{color:var(--b)}
    #six-turns .deck svg{display:block;width:100%;max-width:210px;margin:auto}
    #six-turns .deck:nth-child(1) svg{color:#0b685b}
    #six-turns .deck:nth-child(2) svg{color:#c23e1f}
    #six-turns .chart{display:block;width:100%;margin:8px auto 0}
    #six-turns input{display:block;width:100%;margin:0 auto;height:34px;accent-color:var(--ink);cursor:ew-resize}
    #six-turns .steps{display:flex;gap:4px}
    #six-turns button{font:inherit;color:inherit;background:none;border:1px solid var(--muted);padding:3px;min-height:44px;cursor:pointer;flex:1}
    #six-turns button[aria-pressed=true]{background:var(--ink);color:var(--bg)}
    #six-turns .steps button{font-size:clamp(12px,3vw,15px)}
    #six-turns .head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:12px}
    #six-turns .head button{flex:none;padding:4px 12px}
    #six-turns output{display:block;margin-top:12px;min-height:3.2em}
    </style>
    <div class="head"><span>01 / 头十秒</span><button type="button" id="rpm"></button></div>
    <div class="decks">${discs}</div>
    <svg class="chart" viewBox="-12 -12 564 154" role="img" aria-label="白点的上下位置随时间变化。实线是左盘，虚线是右盘，两端为固定采样时刻。">
      <path d="M0 65H540 M0 0V130 M540 0V130" stroke="currentColor" opacity=".28"/>
      <g fill="none" stroke-width="3.5"><path class="wave" stroke="var(--a)"/><path class="wave" stroke="var(--b)" stroke-dasharray="9 5"/></g>
      <path class="cursor" stroke="currentColor" stroke-width="1.5"/>
      <circle class="pos" r="7" fill="var(--a)"/><circle class="pos" r="4" fill="var(--b)"/>
    </svg>
    <input aria-label="拍照时刻（秒）" type="range" min="0" max="10" step=".1" value="0">
    <div class="steps">${times.map(t => `<button type="button" data-t="${t}">${t} 秒</button>`).join("")}</div>
    <output aria-live="polite"></output>`;
  const slider = box.querySelector("input");
  const rpm = box.querySelector("#rpm");
  const speed = [1, 7];
  const each = (sel, fn) => box.querySelectorAll(sel).forEach(fn);
  const y = (f,t) => Math.cos(Math.PI * f * t / 30);
  const point = (f,t) => [54*t,65-62*y(f,t)];
  function draw() {
    const t = Number(slider.value);
    const x = 54*t;
    const alike = Math.abs(y(1,t)-y(speed[1],t)) < 1e-8;
    const same = Math.abs(Math.sin(Math.PI*(speed[1]-1)*t/60)) < 1e-8;
    each(".needle",(el,i) => el.setAttribute("transform",`rotate(${6*speed[i]*t})`));
    each(".pos",(el,i) => el.setAttribute("transform",`translate(${point(speed[i],t)})`));
    each(".height",(el,i) => el.textContent = "高度 " + (Math.round(y(speed[i],t)*1000)/1000).toFixed(3));
    each("[data-t]",el => el.setAttribute("aria-pressed",Number(el.dataset.t)===t));
    box.querySelector(".cursor").setAttribute("d",`M${x} -7V137`);
    box.querySelector("output").textContent = t.toFixed(1)+" 秒 · "+(same ? "两个白点的位置完全重合。" : alike ? "一样高，却在左右两侧。只存高度会漏掉这个区别。" : "两个白点的高度不同，这一帧能分清。");
  }
  function plot() {
    rpm.textContent = speed[1]===7 ? "右盘换成 13 圈 / 分" : "右盘换回 7 圈 / 分";
    each(".speed",(el,i) => el.textContent = speed[i]);
    each(".wave",(el,i) => el.setAttribute("d","M"+Array.from({length:361},(_,j)=>point(speed[i],j/36).join(",")).join(" L")));
    draw();
  }
  slider.oninput = draw;
  each("[data-t]",el => el.onclick = () => { slider.value=el.dataset.t; draw(); });
  rpm.onclick = () => { speed[1]=speed[1]===7 ? 13 : 7; plot(); };
  plot();
})();
