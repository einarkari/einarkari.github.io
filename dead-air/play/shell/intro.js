// Dead Air: the play page's cover (the engine page's intro-shell slot). The engine page keeps its loading bar and its own
// "click to play"; this adds the title, the art and the notes a first-time player needs.
(function () {
  const css = `
  #da{position:absolute;inset:0;background:#05070b url(shell/cover.jpg) center/cover no-repeat;color:#e8e6e1;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  #da:before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,#05070bcc 0%,#05070b55 35%,#05070bdd 75%,#05070b 100%)}
  #da .t{position:absolute;left:0;right:0;top:9cqh;text-align:center}
  #da h1{margin:0;font:800 min(12cqh,11cqw)/.9 "Oswald","Bebas Neue","Arial Narrow",system-ui,sans-serif;letter-spacing:.06em;text-transform:uppercase;text-shadow:0 .04em .12em #000c}
  #da .s{margin-top:1.4cqh;font-size:min(2.2cqh,3.6cqw);letter-spacing:.18em;text-transform:uppercase;color:#d9a85b}
  #da .n{position:absolute;left:0;right:0;bottom:6cqh;text-align:center;font-size:min(2cqh,3.4cqw);line-height:1.7;color:#c9c6bf;padding:0 16px}
  #da .n b{color:#fff;font-weight:600}
  #da .k{margin-top:1.2cqh;font-size:min(1.7cqh,3cqw);color:#9a978f;letter-spacing:.04em}
  #da .k span{display:inline-block;margin:0 .6em;white-space:nowrap}
  #da kbd{font:inherit;color:#e8e6e1;border:1px solid #ffffff40;border-radius:4px;padding:0 .35em;margin-right:.3em}`;
  ue.shell.register({
    show(el) {
      const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
      el.innerHTML = `<div id="da"><div class="t"><h1>Dead Air</h1><div class="s">A co-op horror game in the North Atlantic</div></div>
        <div class="n"><div><b>Chrome on a computer works best.</b> Single player for now: co-op is in the Mac download.</div>
        <div>Headphones help: the Echo hunts by sound.</div>
        <div class="k"><span><kbd>WASD</kbd>move</span><span><kbd>Shift</kbd>run</span><span><kbd>F</kbd>flashlight</span><span><kbd>E</kbd>use</span><span><kbd>M</kbd>map</span><span><kbd>Tab</kbd>tasks</span><span><kbd>Esc</kbd>menu</span></div></div></div>`;
    },
    handoff() { return Promise.resolve(); }
  });
})();
