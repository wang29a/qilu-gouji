export const reviewStyle=`:root{--bg:#f6f0e2;--card:#fffaf0;--ink:#143c37;--fade:#685533;--border:#c6ac7a;--jade:#146352;--red:#9b301d;--self:#d5e5d1}
:root.night{--bg:#071c1d;--card:#0b2a2b;--ink:#fff2d7;--fade:#d9c799;--border:#806f4d;--jade:#99e2c8;--red:#ffac93;--self:#1e4b42;color-scheme:dark}
*{box-sizing:border-box}
body{margin:auto;max-width:1010px;padding:clamp(12px,3vw,40px);font:16px/1.65 "Songti SC","Noto Serif CJK SC",serif;color:var(--ink);background:var(--bg)}
h1,h2,p{margin:0}h1{letter-spacing:.1em;font-size:clamp(23px,3.5vw,36px)}h1::before{content:"齐鲁";display:inline-block;font:700 13px/1 serif;vertical-align:middle;margin-right:12px;letter-spacing:.05em;writing-mode:vertical-rl;background:#a43624;color:#fff3d4;padding:4px;border:2px double #fff3d4;outline:1px solid #a43624;transform:rotate(-4deg)}
header{display:flex;justify-content:space-between;align-items:center}button{color:var(--ink);background:var(--card);padding:.3em 1em;border:1px solid var(--border);border-radius:4px;font:inherit;cursor:pointer}
p{margin:12px 0;color:var(--fade)}h2{font-size:21px;margin:1.3em 0 .4em}small{color:var(--fade);font-weight:400;font-size:14px}
`;

export const switchPaper=`const toggle=document.getElementById('theme');
function mode(dark){document.documentElement.classList.toggle('night',dark);toggle.textContent=dark?'素笺':'夜色'}
mode(matchMedia('(prefers-color-scheme: dark)').matches);
toggle.onclick=()=>mode(!document.documentElement.classList.contains('night'));
`;
