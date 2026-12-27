# Writes index.html next to this file, with the app's own fonts inside it so it looks right opened from disk
import base64, pathlib
here = pathlib.Path(__file__).parent
fonts = here.parent.parent / "node_modules" / "@fontsource-variable"
def face(name, file, family):
    data = base64.b64encode((fonts / name / "files" / file).read_bytes()).decode()
    return f'@font-face{{font-family:"{family}";src:url(data:font/woff2;base64,{data}) format("woff2");font-weight:100 900}}'
css = face("dm-sans", "dm-sans-latin-wght-normal.woff2", "DM") + face("jetbrains-mono", "jetbrains-mono-latin-wght-normal.woff2", "JB") + face("source-serif-4", "source-serif-4-latin-wght-normal.woff2", "SS")

icons = {
 "read": '<path d="M12 7v14M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
 "lib": '<path d="m16 6 4 14M12 6v14M8 8v12M4 4v16"/>',
 "notes": '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
 "stats": '<path d="M3 3v16a2 2 0 0 0 2 2h16M18 17V9M13 17V5M8 17v-3"/>',
 "set": '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1"/>',
 "search": '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
 "plus": '<path d="M5 12h14M12 5v14"/>',
 "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
}
def ic(n, s=17): return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{icons[n]}</svg>'
def cover(title, author, colour, cls=""): return f'<div class="cover {cls}" style="background:{colour}"><div><b>{title}</b><span>{author}</span></div></div>'

nav = "".join(f'<div class="item{" on" if i=="read" else ""}">{ic(i)}<span>{l}</span><em>{c}</em></div>' for i,l,c in [("read","Reading","2"),("lib","Library","7"),("notes","Notes","5"),("stats","Stats","")])
quote = "“The ferryman did not count the coins. He weighed them in his palm, and seemed to find the answer there.”"
salt = cover("The Salt Road, Volume 3","Imre Vantal","#43364f","big")
field = cover("A Field Guide to Quiet Machines","Odette Marr","#7a3b2e")

desktop = f'''<div class="app desk">
 <aside><div class="brand"><b>OmniReader</b><em>0.4.0</em></div>{nav}<div class="grow"></div><div class="item">{ic("set")}<span>Settings</span></div></aside>
 <div class="col">
  <header><span class="path">Reading</span><span class="iconbtn">{ic("search",16)}</span><span class="btn">{ic("plus",15)}Add books</span></header>
  <main>
   <div class="title"><h1>Reading</h1><div class="eyebrow">2 books open · 1 h 15 min left in this one</div></div>
   <section class="card">
    <div class="head"><span class="eyebrow">Now reading · The Salt Road · Vol. 3</span><span class="badge">EPUB</span></div>
    <div class="hero">{salt}
     <div class="info"><h2>The Salt Road, Volume 3</h2><p>Low Water</p><div class="bar"><i></i></div><div class="meta">62% · page 214 of 340 · about 1 h 15 min left</div><div><span class="btn primary">Continue</span></div></div>
     <div class="stopped"><div class="eyebrow">Where you stopped</div><blockquote>{quote}</blockquote></div>
    </div>
   </section>
   <div class="section"><h3>Also reading</h3><i></i></div>
   <div class="shelf"><div class="book">{field}<div class="bar"><i style="width:30%"></i></div><b>A Field Guide to Quiet Machines</b><span class="meta">page 41 of 130</span></div></div>
   <span class="link eyebrow only-now">See the whole library</span>
   <div class="ground" aria-hidden="true"></div>
  </main>
 </div>
</div>'''

tabs = lambda items: "".join(f'<div class="tab{" on" if i=="read" else ""}">{ic(i,21)}<span>{l}</span></div>' for i,l in items)
phone = f'''<div class="app phone">
 <main>
  <div class="title row"><div><h1>Reading</h1><div class="eyebrow">2 books open</div></div><div class="actions"><span class="iconbtn">{ic("search",19)}</span><span class="iconbtn">{ic("plus",19)}</span><span class="iconbtn only-now">{ic("set",19)}</span></div></div>
  <section class="card">
   <div class="head"><span class="eyebrow">Now reading · Vol. 3</span><span class="badge">EPUB</span></div>
   <div class="hero">{salt}<div class="info"><h2>The Salt Road, Volume 3</h2><p>Low Water</p><div class="bar"><i></i></div><div class="meta">62% · 1 h 15 min left</div><div><span class="btn primary">Continue</span></div></div></div>
  </section>
  <div class="section"><h3>On the shelf</h3><i></i><span class="eyebrow">See all</span></div>
  <div class="shelf"><div class="book">{field}<div class="bar"><i style="width:30%"></i></div><b>A Field Guide to Quiet Machines</b><span class="meta">page 41 of 130</span></div></div>
  <div class="ground" aria-hidden="true"></div>
 </main>
 <nav><span class="only-now tabs">{tabs([("read","Reading"),("lib","Library"),("notes","Notes")])}</span><span class="only-new tabs">{tabs([("read","Reading"),("lib","Library"),("notes","Notes"),("more","More")])}</span></nav>
</div>'''

style = '''
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:DM,system-ui,sans-serif;background:#77746e;padding:14px;color:#111}
.controls{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:12px}
.controls div{display:flex;background:#fff;border-radius:6px;padding:3px;gap:2px}
.controls button{font:500 13px DM,sans-serif;border:0;background:none;padding:7px 14px;border-radius:4px;cursor:pointer;color:#333}
.controls button[aria-pressed=true]{background:#1b1a18;color:#fff}
h4{font:500 12px JB,monospace;color:#fff;text-transform:uppercase;letter-spacing:.08em;margin:6px 0}
/* proposed: the Archive mix */
.app{--fill:#e39b6d;--ink:#8a4217;--rc:3px;--rk:2px;--rb:2px;
 --bg:#fbfbfa;--panel:#f4f4f2;--card:#fff;--line:#e3e2de;--border:#cfcdc7;--fg:#1b1a18;--muted:#585650;--faint:#6b6861;--brand:var(--ink);
 background:var(--bg);color:var(--fg);font-size:13px}
.dark .app{--bg:#0d0d0d;--panel:#111;--card:#141413;--line:#262523;--border:#393734;--fg:#e9e7e2;--muted:#a19e96;--faint:#86837b;--brand:var(--fill)}
/* now: the Handbook mix */
.now .app{--fill:#f5c451;--ink:#855d00;--rc:9px;--rk:7px;--rb:5px}
.now:not(.dark) .app{--faint:#706d66}
.app{--tint:color-mix(in srgb,var(--fill) 13%,transparent);--edge:color-mix(in srgb,var(--brand) 55%,transparent)}
.fit{overflow:hidden;margin-bottom:14px}
.desk{width:1200px;height:880px;display:flex;transform-origin:top left}
.phone{width:375px;height:740px;display:flex;flex-direction:column;transform-origin:top left}
aside{width:204px;background:var(--panel);border-right:1px solid var(--line);padding:10px 8px;display:flex;flex-direction:column;gap:2px}
.brand{display:flex;justify-content:space-between;align-items:baseline;padding:4px 8px 12px;border-bottom:1px solid var(--line);margin-bottom:8px}
.brand b{font-size:15px}
em{font:500 12px JB,monospace;color:var(--faint);font-style:normal}
.item{display:flex;align-items:center;gap:10px;height:36px;padding:0 10px;border:1px solid transparent;border-radius:var(--rk);color:var(--muted);font-size:13.5px}
.item em{margin-left:auto}
.on{color:var(--brand)!important;font-weight:600;background:var(--tint);border-color:var(--edge)!important}
.grow{flex:1}
.col{flex:1;display:flex;flex-direction:column;min-width:0}
header{height:46px;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px;padding:0 12px 0 16px}
.path{margin-right:auto;font:500 12px JB,monospace}
.iconbtn{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px}
.phone .iconbtn{width:44px;height:44px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:36px;padding:0 14px;border:1px solid var(--border);border-radius:var(--rk);background:var(--card);font-weight:500}
.primary{background:var(--fill);color:#19150a;border-color:color-mix(in srgb,var(--fill) 55%,var(--brand));font-weight:700;padding:0 18px}
.phone .primary{height:44px}
main{flex:1;display:flex;flex-direction:column;padding:28px 36px 0;overflow:hidden}
.phone main{padding:16px 16px 0}
.title{margin-bottom:20px}
.title.row{display:flex;justify-content:space-between;align-items:flex-start}
.actions{display:flex;margin-top:-8px}
h1{font-size:27px;line-height:1.15;letter-spacing:-.02em}
.phone h1{font-size:23px}
h1::after{content:"";display:block;width:32px;height:3px;background:var(--fill);margin-top:8px}
.title .eyebrow{margin-top:10px}
.now h1{border-left:3px solid var(--fill);padding-left:12px}
.now h1::after{display:none}
.now .title .eyebrow{margin-top:8px;padding-left:15px}
.eyebrow{font:500 12px/1.4 JB,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--faint)}
.card{border:1px solid var(--line);border-radius:var(--rc);background:var(--card);overflow:hidden;flex:none}
.head{display:flex;justify-content:space-between;align-items:center;gap:10px;min-height:36px;padding:6px 14px;border-bottom:1px solid var(--line)}
.now .head{background:var(--panel)}
.badge{font:700 12px/1 JB,monospace;color:var(--brand);border:1px solid var(--edge);background:var(--tint);border-radius:var(--rb);padding:3px 6px}
.hero{display:flex;gap:24px;padding:20px}
.phone .hero{gap:14px;padding:14px}
.cover{width:100%;aspect-ratio:2/3;border:1px solid var(--border);border-radius:var(--rb);padding:8px;color:#f6f1e7;flex:none}
.cover div{height:100%;border:1px solid #f6f1e759;border-radius:var(--rb);display:flex;flex-direction:column;justify-content:space-between;align-items:center;text-align:center;padding:12px 6px}
.cover b{font:400 15px/1.2 SS,serif}.cover span{font-size:9px}
.cover.big{width:132px}.phone .cover.big{width:92px;align-self:flex-start}.phone .cover.big b{font-size:12px}
.info{flex:1;display:flex;flex-direction:column;justify-content:center;gap:10px;min-width:0}
.info h2{font-size:26px;line-height:1.15;letter-spacing:-.02em}.phone .info h2{font-size:19px}
.info p{color:var(--muted)}
.bar{height:3px;background:var(--line);max-width:520px}
.bar i{display:block;height:100%;width:62%;background:color-mix(in srgb,var(--fill) 55%,var(--brand))}
.meta{font:500 12px JB,monospace;color:var(--faint)}
.stopped{width:260px;align-self:center}
blockquote{margin-top:8px;border-left:2px solid var(--fill);padding-left:14px;font:400 16px/1.5 SS,serif}
.section{display:flex;align-items:center;gap:10px;margin:28px 0 12px}
h3{font-size:15px}.section i{flex:1;height:1px;background:var(--line)}
.shelf{display:flex}
.book{width:128px;display:flex;flex-direction:column}.phone .book{width:106px}
.book .bar{margin-top:8px}.book b{margin-top:8px;line-height:1.3}
.link{margin-top:20px}
.ground{flex:1;min-height:0;margin:24px -36px 0;background-image:linear-gradient(var(--line) 1px,transparent 1px);background-size:100% 28px}
.phone .ground{margin:16px -16px 0}
.now .ground{background:none}
nav{border-top:1px solid var(--line);background:var(--panel);display:flex}
.tabs{display:flex;flex:1}
.tab{flex:1;margin:4px;min-height:52px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font-size:12px;color:var(--muted);border:1px solid transparent;border-radius:var(--rk)}
.only-now{display:none!important}.now .only-now{display:revert!important}.now .iconbtn.only-now{display:inline-flex!important}.now .tabs.only-now{display:flex!important}
.now .only-new{display:none!important}
'''

script = '''
const b=document.body, q=new URLSearchParams(location.search);
function set(group,value){ b.classList.toggle(group==="mix"?"now":"dark", value==="now"||value==="dark");
 document.querySelectorAll(`[data-${group}]`).forEach(x=>x.setAttribute("aria-pressed",x.dataset[group]===value)); }
document.querySelectorAll("button").forEach(x=>x.onclick=()=>x.dataset.mix?set("mix",x.dataset.mix):set("mode",x.dataset.mode));
set("mix",q.get("mix")||"new"); set("mode",q.get("mode")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
function fit(){ for(const f of document.querySelectorAll(".fit")){ const a=f.firstElementChild, s=Math.min(1,(innerWidth-28)/a.offsetWidth); a.style.transform=`scale(${s})`; f.style.height=a.offsetHeight*s+"px"; f.style.width=a.offsetWidth*s+"px"; } }
addEventListener("resize",fit); fit(); document.fonts.ready.then(fit);
'''

page = f'''<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OmniReader style mix mockup</title><style>{css}{style}</style></head><body>
<div class="controls"><div role="group" aria-label="Style"><button data-mix="new">Proposed: Archive</button><button data-mix="now">Now: Handbook</button></div><div role="group" aria-label="Theme"><button data-mode="light">Light</button><button data-mode="dark">Dark</button></div></div>
<h4>Desktop</h4><div class="fit">{desktop}</div><h4>Phone</h4><div class="fit">{phone}</div>
<script>{script}</script></body></html>'''
(here / "index.html").write_text(page, encoding="utf-8")
