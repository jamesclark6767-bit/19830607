import { useState, useEffect, useRef, useCallback } from "react";

const TW_STOCKS = [
  { code: "2330", name: "台積電", sector: "半導體", basePrice: 980 },
  { code: "2317", name: "鴻海",   sector: "電子",   basePrice: 175 },
  { code: "2454", name: "聯發科", sector: "IC設計", basePrice: 1100 },
  { code: "2303", name: "聯電",   sector: "半導體", basePrice: 52  },
  { code: "2412", name: "中華電", sector: "電信",   basePrice: 125 },
  { code: "0050", name: "元大50", sector: "ETF",    basePrice: 180 },
  { code: "2882", name: "國泰金", sector: "金融",   basePrice: 62  },
  { code: "2308", name: "台達電", sector: "電子",   basePrice: 340 },
  { code: "2002", name: "中鋼",   sector: "鋼鐵",   basePrice: 28  },
  { code: "3711", name: "日月光", sector: "封測",   basePrice: 135 },
  { code: "2886", name: "兆豐金", sector: "金融",   basePrice: 42  },
  { code: "2891", name: "中信金", sector: "金融",   basePrice: 35  },
  { code: "3008", name: "大立光", sector: "光學",   basePrice: 2400 },
  { code: "6505", name: "台塑化", sector: "石化",   basePrice: 82  },
  { code: "1301", name: "台塑",   sector: "塑化",   basePrice: 72  },
  { code: "2884", name: "玉山金", sector: "金融",   basePrice: 30  },
  { code: "2379", name: "瑞昱",   sector: "IC設計", basePrice: 570 },
  { code: "2345", name: "智邦",   sector: "網通",   basePrice: 620 },
  { code: "6669", name: "緯穎",   sector: "伺服器", basePrice: 2100 },
  { code: "2383", name: "台光電", sector: "PCB",    basePrice: 430 },
];

const C = {
  bg:"#06091a", panel:"#0b1024", card:"#0f162e",
  border:"#1a2744", gold:"#c9a227", goldDim:"rgba(201,162,39,0.1)", goldLine:"rgba(201,162,39,0.35)",
  up:"#e84040", down:"#22c55e",
  text:"#e2e8f0", textSub:"#7c8fa8", textMuted:"#3d506a",
  blue:"#4a9eff", purple:"#a78bfa", teal:"#2dd4bf", orange:"#fb923c",
  grid:"rgba(26,39,68,0.8)",
  buy1:"#ffd700", buy2:"#fb923c", buy3:"#a78bfa", sell1:"#ff4757",
};

// ── MOCK DATA ─────────────────────────────────────────────────────────────────
function genMock(basePrice, days, seed) {
  let s = seed || 12345;
  const rng = () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 0xffffffff; };
  const norm = () => Math.sqrt(-2*Math.log(rng()+1e-9))*Math.cos(2*Math.PI*rng());
  const out = [];
  let p = basePrice, trend = 0.0003, phase = 0;
  const today = new Date("2026-04-10");
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    if (d.getDay() === 0 || d.getDay() === 6) continue;
    phase += 0.035;
    if (rng() < 0.025) trend = -trend;
    const daily = norm() * 0.018 + trend + Math.sin(phase) * 0.003;
    const open = p;
    p = p * (1 + daily);
    const sw = Math.abs(norm()) * 0.01 + 0.003;
    out.push({
      date: d.toISOString().slice(0,10),
      open: +open.toFixed(2), close: +p.toFixed(2),
      high: +(Math.max(open,p)*(1+sw)).toFixed(2),
      low:  +(Math.min(open,p)*(1-sw)).toFixed(2),
      volume: Math.floor(rng()*40000000+3000000), isMock:true,
    });
  }
  return out;
}

// ── REAL DATA ─────────────────────────────────────────────────────────────────
async function fetchReal(code, days) {
  const now = Math.floor(Date.now()/1000);
  const p1  = now - days * 86400;
  const sym = encodeURIComponent(`${code}.TW`);
  const yahooUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${sym}?interval=1d&period1=${p1}&period2=${now}&events=div`;
  const proxies  = [
    `https://corsproxy.io/?url=${encodeURIComponent(yahooUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(yahooUrl)}`,
  ];
  for (const proxy of proxies) {
    try {
      const res = await fetch(proxy, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const j = await res.json();
      const r = j?.chart?.result?.[0];
      if (!r) continue;
      const ts = r.timestamp || [];
      const q  = r.indicators?.quote?.[0];
      if (!q || !ts.length) continue;
      const candles = ts.map((t,i) => ({
        date:   new Date(t*1000).toISOString().slice(0,10),
        open:   +(q.open[i]||0).toFixed(2), close: +(q.close[i]||0).toFixed(2),
        high:   +(q.high[i]||0).toFixed(2), low:   +(q.low[i]||0).toFixed(2),
        volume: q.volume[i]||0, isMock:false,
      })).filter(c => c.high>0 && c.low>0);
      if (candles.length >= 20) return candles;
    } catch { /* next proxy */ }
  }
  return null;
}

// ── CHAN ENGINE ───────────────────────────────────────────────────────────────
function processContainment(raw) {
  if (!raw.length) return [];
  const res = [{ ...raw[0], origIdx:0 }];
  for (let i = 1; i < raw.length; i++) {
    const prev = res[res.length-1], curr = raw[i];
    if ((prev.high>=curr.high && prev.low<=curr.low)||(curr.high>=prev.high && curr.low<=prev.low)) {
      const dir = res.length>=2 ? (res[res.length-2].high < prev.high ? 1 : -1) : 1;
      if (dir===1) { prev.high=Math.max(prev.high,curr.high); prev.low=Math.max(prev.low,curr.low); }
      else         { prev.high=Math.min(prev.high,curr.high); prev.low=Math.min(prev.low,curr.low); }
      prev.close=curr.close; prev.date=curr.date; prev.origIdx=i;
    } else { res.push({ ...curr, origIdx:i }); }
  }
  return res;
}

function detectFractals(proc) {
  const out = [];
  for (let i = 1; i < proc.length-1; i++) {
    const [a,b,c] = [proc[i-1],proc[i],proc[i+1]];
    if (b.high>a.high && b.high>c.high) out.push({ type:"top", idx:b.origIdx, procIdx:i, price:b.high, date:b.date });
    else if (b.low<a.low && b.low<c.low) out.push({ type:"bot", idx:b.origIdx, procIdx:i, price:b.low, date:b.date });
  }
  return out;
}

function buildBi(frac) {
  if (frac.length<2) return [];
  const bi = []; let anch = frac[0];
  for (let i = 1; i < frac.length; i++) {
    const curr = frac[i];
    if (curr.type !== anch.type) {
      if (curr.procIdx - anch.procIdx >= 4) { bi.push({ start:anch, end:curr, dir:anch.type==="bot"?1:-1 }); anch=curr; }
    } else {
      if (curr.type==="top" && curr.price>anch.price) anch=curr;
      else if (curr.type==="bot" && curr.price<anch.price) anch=curr;
    }
  }
  return bi;
}

function findZS(bi) {
  const zs = [];
  for (let i = 0; i <= bi.length-3; i++) {
    const [b1,b2,b3] = [bi[i],bi[i+1],bi[i+2]];
    const zh = Math.min(Math.max(b1.start.price,b1.end.price),Math.max(b2.start.price,b2.end.price),Math.max(b3.start.price,b3.end.price));
    const zl = Math.max(Math.min(b1.start.price,b1.end.price),Math.min(b2.start.price,b2.end.price),Math.min(b3.start.price,b3.end.price));
    if (zh > zl) zs.push({ high:zh, low:zl, mid:(zh+zl)/2, startIdx:b1.start.idx, endIdx:b3.end.idx, startDate:b1.start.date, endDate:b3.end.date, pct:(zh-zl)/zl*100 });
  }
  return zs;
}

function calcMACD(closes) {
  if (closes.length<35) return null;
  const ema=(arr,p)=>{ const k=2/(p+1),r=[arr[0]]; for(let i=1;i<arr.length;i++) r.push(arr[i]*k+r[i-1]*(1-k)); return r; };
  const ef=ema(closes,12), es=ema(closes,26);
  const ml=ef.map((v,i)=>v-es[i]).slice(25);
  const sl=ema(ml,9);
  return { macd:ml, signal:sl, hist:ml.map((v,i)=>v-sl[i]), offset:25 };
}

function detectBeichi(bi, md) {
  if (!md || bi.length<3) return [];
  const out=[], { hist, offset } = md;
  const area=(s,e)=>{ const a=Math.max(0,s-offset),b=Math.min(hist.length-1,e-offset); return a>=b?0:hist.slice(a,b+1).reduce((sum,v)=>sum+Math.abs(v),0); };
  for (let i=2; i<bi.length; i++) {
    const [p,c]=[bi[i-2],bi[i]];
    if (p.dir!==c.dir) continue;
    const [ap,ac]=[area(p.start.idx,p.end.idx), area(c.start.idx,c.end.idx)];
    if (c.dir===1  && c.end.price>=p.end.price && ac<ap*0.8) out.push({ type:"sell_beichi", idx:c.end.idx, date:c.end.date, price:c.end.price });
    if (c.dir===-1 && c.end.price<=p.end.price && ac<ap*0.8) out.push({ type:"buy_beichi",  idx:c.end.idx, date:c.end.date, price:c.end.price });
  }
  return out;
}

function identifyPts(bi, zs, bei) {
  const pts=[], bSet=new Set(bei.map(b=>b.idx));
  bi.forEach((st,i) => {
    const ep=st.end;
    if (ep.type==="bot" && bSet.has(ep.idx)) pts.push({ type:"buy1",  label:"①買", price:ep.price, idx:ep.idx, date:ep.date });
    if (ep.type==="top" && bSet.has(ep.idx)) pts.push({ type:"sell1", label:"①賣", price:ep.price, idx:ep.idx, date:ep.date });
    if (i>0 && ep.type==="bot") zs.forEach(z=>{ if (bi[i-1].end.idx>=z.startIdx && bi[i-1].end.idx<=z.endIdx && ep.price>=z.low*0.97) pts.push({ type:"buy2", label:"②買", price:ep.price, idx:ep.idx, date:ep.date }); });
    if (ep.type==="top") zs.forEach(z=>{ if (st.start.idx>=z.startIdx && st.start.idx<=z.endIdx && ep.price>z.high) pts.push({ type:"buy3", label:"③買", price:ep.price, idx:ep.idx, date:ep.date }); });
    if (ep.type==="bot") zs.forEach(z=>{ if (st.start.idx>=z.startIdx && st.start.idx<=z.endIdx && ep.price<z.low)  pts.push({ type:"sell3",label:"③賣", price:ep.price, idx:ep.idx, date:ep.date }); });
  });
  const seen=new Set();
  return pts.filter(p=>{ const k=`${p.idx}${p.type}`; if(seen.has(k)) return false; seen.add(k); return true; });
}

// ── DRAW ──────────────────────────────────────────────────────────────────────
function drawMain(canvas, candles, bi, zs, pts, fractals, vp) {
  if (!canvas || !candles.length) return;
  const dpr=window.devicePixelRatio||1, ctx=canvas.getContext("2d");
  const W=canvas.width/dpr, H=canvas.height/dpr;
  ctx.save(); ctx.scale(dpr,dpr);
  ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
  const P={t:18,r:70,b:22,l:6}, cw=W-P.l-P.r, ch=H-P.t-P.b;
  const data=candles.slice(vp.start,vp.end);
  if (!data.length) { ctx.restore(); return; }
  const mn=Math.min(...data.map(c=>c.low))*0.997, mx=Math.max(...data.map(c=>c.high))*1.003, pr=mx-mn||1;
  const xs=cw/data.length;
  const tx=i=>P.l+(i+0.5)*xs, ty=p=>P.t+(mx-p)/pr*ch;
  const di=d=>data.findIndex(c=>c.date===d);

  // Grid
  for (let g=0;g<=5;g++) {
    const y=P.t+ch/5*g, p=mx-pr/5*g;
    ctx.strokeStyle=C.grid; ctx.lineWidth=0.5;
    ctx.beginPath(); ctx.moveTo(P.l,y); ctx.lineTo(W-P.r,y); ctx.stroke();
    ctx.fillStyle=C.textMuted; ctx.font="10px 'JetBrains Mono',monospace"; ctx.textAlign="left";
    ctx.fillText(p.toFixed(1), W-P.r+4, y+4);
  }

  // ZS
  zs.forEach(z => {
    const si=di(z.startDate), ei=di(z.endDate);
    const x1=P.l+(si>=0?si:0)*xs, x2=P.l+(ei>=0?ei+1:data.length)*xs;
    const y1=ty(z.high), y2=ty(z.low);
    ctx.fillStyle="rgba(201,162,39,0.05)"; ctx.fillRect(x1,y1,x2-x1,y2-y1);
    ctx.strokeStyle="rgba(201,162,39,0.4)"; ctx.lineWidth=1;
    ctx.setLineDash([5,3]); ctx.strokeRect(x1,y1,x2-x1,y2-y1); ctx.setLineDash([]);
    const ym=ty(z.mid); ctx.strokeStyle="rgba(201,162,39,0.18)"; ctx.lineWidth=0.5;
    ctx.setLineDash([2,4]); ctx.beginPath(); ctx.moveTo(x1,ym); ctx.lineTo(x2,ym); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle=C.gold; ctx.font="bold 9px 'Noto Sans TC',sans-serif"; ctx.textAlign="left";
    ctx.fillText("中樞",x1+3,y1+11);
    ctx.font="9px 'JetBrains Mono',monospace";
    ctx.fillText(z.high.toFixed(1),W-P.r+4,y1+4); ctx.fillStyle=C.textMuted; ctx.fillText(z.low.toFixed(1),W-P.r+4,y2+4);
  });

  // Bi
  bi.forEach(st => {
    const si=di(st.start.date), ei=di(st.end.date);
    if (si<0||ei<0) return;
    ctx.beginPath(); ctx.strokeStyle="rgba(74,158,255,0.55)"; ctx.lineWidth=1.2; ctx.setLineDash([3,2]);
    ctx.moveTo(tx(si),ty(st.start.price)); ctx.lineTo(tx(ei),ty(st.end.price)); ctx.stroke(); ctx.setLineDash([]);
  });

  // Candles
  data.forEach((c,i) => {
    const x=tx(i), bw=Math.max(xs*0.56,2), isUp=c.close>=c.open, col=isUp?C.up:C.down;
    ctx.strokeStyle=col; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(x,ty(c.high)); ctx.lineTo(x,ty(c.low)); ctx.stroke();
    const bt=ty(Math.max(c.open,c.close)), bh=Math.max(Math.abs(ty(c.open)-ty(c.close)),1.5);
    ctx.fillStyle=isUp?col:C.bg; ctx.fillRect(x-bw/2,bt,bw,bh);
    if (!isUp) { ctx.strokeStyle=col; ctx.lineWidth=1; ctx.strokeRect(x-bw/2,bt,bw,bh); }
  });

  // Fractals
  fractals.forEach(f => {
    const i=data.findIndex(c=>c.date===f.date); if (i<0) return;
    const x=tx(i); ctx.fillStyle=f.type==="top"?C.sell1:C.teal;
    ctx.beginPath();
    if (f.type==="top") { const y=ty(f.price)-9; ctx.moveTo(x,y+7); ctx.lineTo(x-4,y); ctx.lineTo(x+4,y); }
    else { const y=ty(f.price)+9; ctx.moveTo(x,y-7); ctx.lineTo(x-4,y); ctx.lineTo(x+4,y); }
    ctx.closePath(); ctx.fill();
  });

  // Points
  pts.forEach(pt => {
    const i=data.findIndex((_,idx)=>vp.start+idx===pt.idx); if(i<0) return;
    const x=tx(i), isBuy=pt.type.startsWith("buy"), y=isBuy?ty(pt.price)+20:ty(pt.price)-10;
    const col=pt.type==="buy1"?C.buy1:pt.type==="buy2"?C.buy2:pt.type==="buy3"?C.buy3:C.sell1;
    ctx.shadowColor=col; ctx.shadowBlur=8;
    ctx.fillStyle=col; ctx.font="bold 10px 'Noto Sans TC',sans-serif"; ctx.textAlign="center";
    ctx.fillText(pt.label,x,y); ctx.shadowBlur=0;
  });

  // X labels
  const step=Math.max(1,Math.floor(data.length/7));
  for (let i=0;i<data.length;i+=step) {
    ctx.fillStyle=C.textMuted; ctx.font="9px monospace"; ctx.textAlign="center";
    ctx.fillText(data[i].date?.slice(5)||"",tx(i),H-5);
  }
  ctx.restore();
}

function drawMACD(canvas, md, candles, vp) {
  if (!canvas || !md) return;
  const dpr=window.devicePixelRatio||1, ctx=canvas.getContext("2d");
  const W=canvas.width/dpr, H=canvas.height/dpr;
  ctx.save(); ctx.scale(dpr,dpr);
  ctx.fillStyle=C.bg; ctx.fillRect(0,0,W,H);
  const P={t:6,r:70,b:12,l:6}, cw=W-P.l-P.r, ch=H-P.t-P.b;
  const data=candles.slice(vp.start,vp.end); if (!data.length) { ctx.restore(); return; }
  const { hist,macd,signal,offset } = md;
  const s=Math.max(0,vp.start-offset), e=Math.min(hist.length,vp.end-offset);
  const hs=hist.slice(s,e), ms=macd.slice(s,e), ss=signal.slice(s,e);
  if (!hs.length) { ctx.restore(); return; }
  const all=[...hs,...ms,...ss], vMin=Math.min(...all)*1.2, vMax=Math.max(...all)*1.2, vR=vMax-vMin||1;
  const xs=cw/data.length, tx=i=>P.l+(i+0.5)*xs, ty=v=>P.t+(vMax-v)/vR*ch;
  const zY=ty(0), dOff=vp.start>offset?0:offset-vp.start;
  ctx.strokeStyle=C.grid; ctx.lineWidth=0.5;
  ctx.beginPath(); ctx.moveTo(P.l,zY); ctx.lineTo(W-P.r,zY); ctx.stroke();
  hs.forEach((v,i) => {
    const xi=i+dOff; if(xi>=data.length) return;
    const x=tx(xi), bw=Math.max(xs*0.5,1.5);
    ctx.fillStyle=v>=0?"rgba(232,64,64,0.7)":"rgba(34,197,94,0.7)";
    ctx.fillRect(x-bw/2, v>=0?ty(v):zY, bw, Math.max(Math.abs(ty(v)-zY),1));
  });
  const ln=(arr,col,lw)=>{ ctx.beginPath(); ctx.strokeStyle=col; ctx.lineWidth=lw; arr.forEach((v,i)=>{ const xi=i+dOff; if(xi>=data.length) return; i===0?ctx.moveTo(tx(xi),ty(v)):ctx.lineTo(tx(xi),ty(v)); }); ctx.stroke(); };
  ln(ms,C.blue,1.2); ln(ss,C.orange,1);
  ctx.fillStyle=C.textMuted; ctx.font="9px monospace"; ctx.textAlign="left";
  ctx.fillText("MACD(12,26,9)",P.l+2,P.t+10);
  const lh=hs[hs.length-1];
  if (lh!==undefined) { ctx.fillStyle=lh>=0?C.up:C.down; ctx.fillText(`柱:${lh.toFixed(3)}`,W-P.r+4,P.t+10); }
  ctx.restore();
}

// ── CANVAS AUTO-RESIZE ────────────────────────────────────────────────────────
function CanvasBox({ refProp, style }) {
  useEffect(() => {
    const el = refProp.current; if (!el) return;
    const dpr = window.devicePixelRatio || 1;
    const fit = () => { const p=el.parentElement; if(!p) return; el.width=p.clientWidth*dpr; el.height=p.clientHeight*dpr; el.style.width=p.clientWidth+"px"; el.style.height=p.clientHeight+"px"; };
    fit(); const ro=new ResizeObserver(fit); ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, []);
  return <canvas ref={refProp} style={{ display:"block", ...style }}/>;
}

const RANGES = { "1mo":40,"3mo":100,"6mo":200,"1y":380,"2y":740 };
const Chip = ({ active, color, onClick, children }) => (
  <button onClick={onClick} style={{ padding:"3px 9px",borderRadius:"4px",fontSize:"11px",cursor:"pointer",border:"none",fontFamily:"inherit",transition:"all 0.15s",background:active?(color||C.gold):C.border,color:active?(color?"#fff":"#000"):C.textSub }}>{children}</button>
);
const StatRow = ({ label, val, color }) => (
  <div style={{ display:"flex",justifyContent:"space-between",padding:"4px 0",borderBottom:`1px solid ${C.border}` }}>
    <span style={{ fontSize:"11px",color:C.textMuted }}>{label}</span>
    <span style={{ fontSize:"11px",color:color||C.text,fontFamily:"monospace" }}>{val??"—"}</span>
  </div>
);

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [stock,   setStock]   = useState(TW_STOCKS[0]);
  const [candles, setCandles] = useState([]);
  const [chan,    setChan]    = useState({ fractals:[],bi:[],zs:[],pts:[],bei:[] });
  const [md,      setMd]      = useState(null);
  const [info,    setInfo]    = useState({});
  const [loading, setLoading] = useState(false);
  const [srcMsg,  setSrcMsg]  = useState("");
  const [range,   setRange]   = useState("6mo");
  const [vp,      setVp]      = useState({ start:0, end:80 });
  const [query,   setQuery]   = useState("");
  const [drop,    setDrop]    = useState(false);
  const [aiText,  setAiText]  = useState("");
  const [aiLoad,  setAiLoad]  = useState(false);
  const [lay,     setLay]     = useState({ frac:true,bi:true,zs:true,pts:true });

  const mainRef = useRef(null);
  const macdRef = useRef(null);
  const drag    = useRef({ on:false, x:0, vp:null });

  const load = useCallback(async (sk, r) => {
    setLoading(true); setSrcMsg(""); setAiText("");
    const days = RANGES[r]||200;
    let data = null, src = "";
    try { data = await fetchReal(sk.code, days+10); if (data) src = "✓ Yahoo Finance 即時資料"; }
    catch { /* ignore */ }
    if (!data || data.length < 20) {
      const seed = sk.code.split("").reduce((a,c)=>a+c.charCodeAt(0),0);
      data = genMock(sk.basePrice, days, seed);
      src  = "⚠ 模擬資料（網路限制）— 纏論演算完整";
    }
    const last=data[data.length-1], prev=data[data.length-2];
    setInfo({ price:last.close, change:prev?(last.close-prev.close)/prev.close*100:0, open:last.open, high:last.high, low:last.low, vol:last.volume });
    const proc=processContainment(data), frac=detectFractals(proc);
    const bi=buildBi(frac), zs=findZS(bi);
    const macdData=calcMACD(data.map(c=>c.close));
    const bei=macdData?detectBeichi(bi,macdData):[];
    const pts=identifyPts(bi,zs,bei);
    setCandles(data); setChan({ fractals:frac,bi,zs,pts,bei });
    setMd(macdData); setSrcMsg(src);
    setVp({ start:Math.max(0,data.length-80), end:data.length });
    setLoading(false);
  }, []);

  useEffect(() => { load(stock, range); }, [stock.code, range]);

  useEffect(() => {
    if (!candles.length) return;
    drawMain(mainRef.current, candles, lay.bi?chan.bi:[], lay.zs?chan.zs:[], lay.pts?chan.pts:[], lay.frac?chan.fractals:[], vp);
    drawMACD(macdRef.current, md, candles, vp);
  }, [candles, chan, md, vp, lay]);

  const onWheel = e => { e.preventDefault(); const d=e.deltaY>0?6:-6; setVp(v=>{ const span=Math.max(20,Math.min(candles.length,v.end-v.start+d)),end=Math.min(candles.length,v.end); return{ start:Math.max(0,end-span),end }; }); };
  const onMD = e => { drag.current={ on:true, x:e.clientX, vp:{...vp} }; };
  const onMM = e => { if (!drag.current.on) return; const span=drag.current.vp.end-drag.current.vp.start, w=mainRef.current?.parentElement?.clientWidth||600, sh=Math.round(-(e.clientX-drag.current.x)/(w/span)), st=Math.max(0,Math.min(candles.length-span,drag.current.vp.start+sh)); setVp({ start:st,end:st+span }); };
  const onMU = () => { drag.current.on=false; };

  const runAI = async () => {
    setAiLoad(true); setAiText("");
    const last=candles[candles.length-1], lz=chan.zs.slice(-1)[0], lb=chan.bi.slice(-1)[0];
    const rPts=chan.pts.slice(-4).map(p=>`${p.label}@${p.price.toFixed(2)}`).join("、")||"無";
    const bStr=chan.bei.slice(-3).map(b=>`${b.type==="buy_beichi"?"底背馳":"頂背馳"}@${b.price.toFixed(2)}`).join("、")||"無";
    const prompt=`你是缠中说禅纏論專業分析師，請用繁體中文簡潔分析（限250字）。

股票：${stock.name}(${stock.code}) | 現價${last?.close.toFixed(2)} | 漲跌${info.change?.toFixed(2)}%
分型${chan.fractals.length}個 | 筆${chan.bi.length}筆(最新${lb?.dir===1?"上升":"下降"}) | 中樞${chan.zs.length}個
最近中樞：${lz?`高${lz.high.toFixed(2)}/低${lz.low.toFixed(2)}`:"無"} | 背馳：${bStr} | 買賣點：${rPts}
MACD柱：${md?.hist?.slice(-1)[0]?.toFixed(4)}

請分析：1)走勢結構 2)背馳判斷 3)操作建議(含止損) 4)風險`;
    try {
      const res=await fetch("https://api.anthropic.com/v1/messages",{ method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ model:"claude-sonnet-4-20250514", max_tokens:600, messages:[{role:"user",content:prompt}] }) });
      const j=await res.json();
      setAiText(j.content?.map(c=>c.text||"").join("")||"分析失敗");
    } catch { setAiText("AI服務暫時無法連線"); } finally { setAiLoad(false); }
  };

  const filtered=TW_STOCKS.filter(s=>s.code.includes(query)||s.name.includes(query));
  const isMock=srcMsg.startsWith("⚠");

  return (
    <div style={{ fontFamily:"'Noto Sans TC',sans-serif", background:C.bg, color:C.text, height:"100vh", display:"flex", flexDirection:"column", overflow:"hidden" }}>
      <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;600;700&family=Noto+Serif+TC:wght@700&family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet"/>

      {/* Header */}
      <div style={{ background:C.panel, borderBottom:`1px solid ${C.border}`, padding:"8px 14px", display:"flex", alignItems:"center", gap:"10px", flexShrink:0, flexWrap:"wrap" }}>
        <div style={{ fontSize:"16px", fontWeight:700, color:C.gold, fontFamily:"'Noto Serif TC',serif" }}>纏論 · 台股分析</div>

        <div style={{ position:"relative", minWidth:"170px" }}>
          <input style={{ background:C.card, border:`1px solid ${C.border}`, borderRadius:"5px", color:C.text, padding:"5px 10px", fontSize:"12px", outline:"none", fontFamily:"inherit", width:"100%" }}
            placeholder="代碼 / 名稱..." value={query}
            onChange={e=>{ setQuery(e.target.value); setDrop(true); }}
            onFocus={()=>setDrop(true)} onBlur={()=>setTimeout(()=>setDrop(false),200)}/>
          {drop && filtered.length>0 && (
            <div style={{ position:"absolute", top:"100%", left:0, right:0, background:C.card, border:`1px solid ${C.border}`, borderRadius:"5px", zIndex:99, maxHeight:"190px", overflowY:"auto", marginTop:"2px" }}>
              {filtered.slice(0,12).map(s=>(
                <div key={s.code} onClick={()=>{ setStock(s); setQuery(""); setDrop(false); }}
                  style={{ padding:"6px 10px", cursor:"pointer", fontSize:"12px", display:"flex", justifyContent:"space-between", borderBottom:`1px solid ${C.border}22` }}
                  onMouseEnter={e=>e.currentTarget.style.background=C.border}
                  onMouseLeave={e=>e.currentTarget.style.background=""}>
                  <span><b style={{color:C.gold}}>{s.code}</b> {s.name}</span>
                  <span style={{color:C.textMuted,fontSize:"10px"}}>{s.sector}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ fontWeight:700, fontSize:"13px" }}><span style={{color:C.gold}}>{stock.code}</span><span style={{color:C.textSub,marginLeft:"6px"}}>{stock.name}</span></div>

        {info.price && (
          <div style={{ display:"flex", alignItems:"baseline", gap:"6px" }}>
            <span style={{ fontSize:"22px", fontFamily:"'JetBrains Mono',monospace", fontWeight:700, color:info.change>=0?C.up:C.down }}>{info.price.toFixed(2)}</span>
            <span style={{ fontSize:"12px", color:info.change>=0?C.up:C.down, fontFamily:"monospace" }}>{info.change>=0?"▲":"▼"}{Math.abs(info.change).toFixed(2)}%</span>
          </div>
        )}

        <div style={{flex:1}}/>
        <div style={{display:"flex",gap:"3px"}}>{Object.keys(RANGES).map(r=><Chip key={r} active={range===r} onClick={()=>setRange(r)}>{r}</Chip>)}</div>
        <button onClick={()=>load(stock,range)} disabled={loading}
          style={{ background:C.gold, color:"#000", border:"none", borderRadius:"5px", padding:"6px 12px", fontSize:"12px", cursor:"pointer", fontWeight:600, fontFamily:"inherit", opacity:loading?0.6:1 }}>
          {loading?"⏳":"↺ 刷新"}
        </button>
      </div>

      {srcMsg && (
        <div style={{ background:isMock?"rgba(251,146,60,0.07)":"rgba(34,197,94,0.05)", borderBottom:`1px solid ${isMock?C.orange+"33":C.down+"22"}`, padding:"3px 14px", fontSize:"11px", color:isMock?C.orange:C.down, display:"flex", gap:"8px" }}>
          <span>{srcMsg}</span>
          {isMock && <span style={{color:C.textMuted}}>纏論分析・MACD背馳・三類買賣點 完整呈現</span>}
        </div>
      )}

      {/* Body */}
      <div style={{ flex:1, display:"flex", overflow:"hidden" }}>

        {/* Charts */}
        <div style={{ flex:1, display:"flex", flexDirection:"column", overflow:"hidden", borderRight:`1px solid ${C.border}` }}>

          {/* Toolbar */}
          <div style={{ background:C.panel, borderBottom:`1px solid ${C.border}`, padding:"5px 10px", display:"flex", gap:"5px", alignItems:"center", flexShrink:0, flexWrap:"wrap" }}>
            <span style={{fontSize:"10px",color:C.textMuted}}>層：</span>
            {[["frac","分型",C.teal],["bi","筆",C.blue],["zs","中樞",C.gold],["pts","買賣點",C.buy1]].map(([k,l,col])=>(
              <Chip key={k} active={lay[k]} color={col} onClick={()=>setLay(v=>({...v,[k]:!v[k]}))}>
                {l}
              </Chip>
            ))}
            <div style={{flex:1}}/>
            <span style={{fontSize:"10px",color:C.textMuted,fontFamily:"monospace"}}>{candles[vp.start]?.date} ~ {candles[vp.end-1]?.date} | {vp.end-vp.start}根</span>
            {[["‹",()=>setVp(v=>{const s=Math.max(0,v.start-Math.floor((vp.end-vp.start)/3));return{start:s,end:s+(vp.end-vp.start)};})],
              ["›",()=>setVp(v=>{const e=Math.min(candles.length,v.end+Math.floor((vp.end-vp.start)/3));return{start:e-(vp.end-vp.start),end:e};})],
              ["最新",()=>setVp({start:Math.max(0,candles.length-80),end:candles.length})]
            ].map(([l,fn])=><Chip key={l} onClick={fn}>{l}</Chip>)}
          </div>

          <div style={{ flex:"1 1 0", position:"relative", overflow:"hidden", cursor:"crosshair" }}
            onWheel={onWheel} onMouseDown={onMD} onMouseMove={onMM} onMouseUp={onMU} onMouseLeave={onMU}>
            {loading && (
              <div style={{ position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",background:"rgba(6,9,26,0.87)",zIndex:9,gap:"8px" }}>
                <div style={{fontSize:"13px",color:C.gold}}>◌ 嘗試連接 Yahoo Finance...</div>
                <div style={{fontSize:"11px",color:C.textMuted}}>若連線失敗將自動切換模擬資料</div>
              </div>
            )}
            <CanvasBox refProp={mainRef}/>
          </div>

          <div style={{ flex:"0 0 88px", borderTop:`1px solid ${C.border}`, overflow:"hidden" }}>
            <CanvasBox refProp={macdRef}/>
          </div>

          {/* Legend */}
          <div style={{ background:C.panel, borderTop:`1px solid ${C.border}`, padding:"4px 12px", display:"flex", gap:"12px", flexWrap:"wrap", flexShrink:0 }}>
            {[[C.up,"紅漲"],[C.down,"綠跌"],[C.sell1,"頂分型"],[C.teal,"底分型"],[C.blue,"筆"],[C.gold,"中樞"],[C.buy1,"①買"],[C.buy2,"②買"],[C.buy3,"③買"],[C.sell1,"①③賣"],[C.blue,"MACD"],[C.orange,"Signal"]].map(([c,t])=>(
              <div key={t} style={{display:"flex",alignItems:"center",gap:"4px",fontSize:"10px",color:C.textSub}}>
                <div style={{width:10,height:2,background:c,borderRadius:1}}/>{t}
              </div>
            ))}
          </div>
        </div>

        {/* Right panel */}
        <div style={{ width:"285px", display:"flex", flexDirection:"column", overflow:"hidden", flexShrink:0 }}>

          <div style={{ padding:"10px", borderBottom:`1px solid ${C.border}` }}>
            <div style={{fontSize:"10px",color:C.textMuted,letterSpacing:"0.08em",marginBottom:"5px"}}>即時行情</div>
            {info.price ? <>
              <StatRow label="開盤" val={info.open?.toFixed(2)}/>
              <StatRow label="最高" val={info.high?.toFixed(2)} color={C.up}/>
              <StatRow label="最低" val={info.low?.toFixed(2)}  color={C.down}/>
              <StatRow label="成交量" val={info.vol?(info.vol/1000).toFixed(0)+"K":"—"}/>
            </> : <div style={{fontSize:"12px",color:C.textMuted}}>載入中...</div>}
          </div>

          <div style={{ padding:"10px", borderBottom:`1px solid ${C.border}` }}>
            <div style={{fontSize:"10px",color:C.textMuted,letterSpacing:"0.08em",marginBottom:"5px"}}>纏論指標</div>
            <StatRow label="分型數" val={chan.fractals.length}/>
            <StatRow label="筆數"   val={chan.bi.length}/>
            <StatRow label="中樞數" val={chan.zs.length}/>
            <StatRow label="背馳信號" val={chan.bei.length} color={chan.bei.length>0?C.gold:C.textSub}/>
            <StatRow label="最近買賣點" val={chan.pts.slice(-1)[0]?.label||"無"} color={C.buy1}/>
            {chan.zs.slice(-1)[0] && (() => { const z=chan.zs.slice(-1)[0]; return (
              <div style={{ marginTop:"8px", background:C.goldDim, border:`1px solid ${C.goldLine}`, borderRadius:"5px", padding:"7px 8px", fontSize:"11px" }}>
                <div style={{color:C.gold,fontWeight:600,marginBottom:"4px"}}>最近中樞</div>
                {[["上沿",z.high.toFixed(2),C.up],["中軸",z.mid.toFixed(2),C.gold],["下沿",z.low.toFixed(2),C.down],["區間",z.pct.toFixed(1)+"%",C.textSub]].map(([l,v,c])=>(
                  <div key={l} style={{display:"flex",justifyContent:"space-between",padding:"2px 0"}}>
                    <span style={{color:C.textMuted}}>{l}</span>
                    <span style={{color:c,fontFamily:"monospace"}}>{v}</span>
                  </div>
                ))}
              </div>
            ); })()}
          </div>

          <div style={{ flex:1, display:"flex", flexDirection:"column", padding:"10px", overflow:"hidden" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:"8px" }}>
              <span style={{fontSize:"10px",color:C.textMuted,letterSpacing:"0.08em"}}>纏論 AI 分析</span>
              <button onClick={runAI} disabled={aiLoad||!candles.length}
                style={{ background:C.purple,color:"#fff",border:"none",borderRadius:"5px",padding:"5px 10px",fontSize:"11px",cursor:"pointer",fontWeight:600,fontFamily:"inherit",opacity:aiLoad?0.6:1 }}>
                {aiLoad?"分析中...":"⚡ 智能分析"}
              </button>
            </div>
            <div style={{ flex:1, overflowY:"auto", background:C.panel, border:`1px solid ${C.border}`, borderRadius:"5px", padding:"10px", fontSize:"12px", lineHeight:"1.9", color:C.textSub, whiteSpace:"pre-wrap" }}>
              {aiLoad ? (
                <div style={{textAlign:"center",paddingTop:"28px",color:C.gold,lineHeight:2.2}}>◌ 分析中...<br/><span style={{fontSize:"10px",color:C.textMuted}}>分型・筆・中樞・背馳</span></div>
              ) : aiText ? aiText.split("\n").map((l,i)=>(
                <p key={i} style={{margin:"2px 0",color:/^\d\.|^【/.test(l)?C.text:C.textSub,fontWeight:/^\d\.|^【/.test(l)?600:400}}>
                  {l.replace(/\*\*/g,"")}
                </p>
              )) : (
                <div style={{textAlign:"center",paddingTop:"18px",color:C.textMuted,lineHeight:2.3}}>
                  點擊「智能分析」<br/>獲取 <span style={{color:C.gold}}>纏論</span> 解讀<br/>
                  <span style={{fontSize:"10px"}}>分型・筆・中樞・背馳・買賣點</span>
                </div>
              )}
            </div>
          </div>

          <div style={{padding:"5px 10px",fontSize:"9px",color:C.textMuted,borderTop:`1px solid ${C.border}`,lineHeight:1.7}}>
            ⚠ 僅供技術分析參考，不構成投資建議
          </div>
        </div>
      </div>

      <style>{`*{box-sizing:border-box}::-webkit-scrollbar{width:4px;height:4px}::-webkit-scrollbar-track{background:${C.bg}}::-webkit-scrollbar-thumb{background:${C.border};border-radius:2px}`}</style>
    </div>
  );
}
