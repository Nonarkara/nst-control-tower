import {useEffect,useMemo,useState} from "react";
import {walk,distance,type Point,type Network} from "../lib/cityWalk";
import {useAtlasFlood} from "./AtlasFlood";
import {atlasCoordinates} from "../lib/cityAtlasFlood";
import "../styles/city-atlas.css";

type Place=[number,number,string,string,string];
type Base={boundary:string;water:string;roads:string;main:string;places:Place[]};
type Data={cells:[number,number,number][];base:Base;figure:string[];green:number[];syntax:[string,number][];walk:Network};
const modes=["figure","green","syntax","lynch","walk"] as const;
type Mode=typeof modes[number];
const names=["Figure / ground","Green cover","Space syntax","Lynch","15 min"];
const thai=["อาคาร / พื้นที่ว่าง","พื้นที่สีเขียว","โครงข่าย","จินตภาพ","เดิน 15 นาที"];
const ink="#18252b",blue="#167795",red="#c53d20";
const heat=["#65787f","#276789","#006d60","#a85600","#942516"];
const center:Point=[5670,4900];

function vegetation(runs:number[]){
  const canvas=document.createElement("canvas");
  canvas.width=972;canvas.height=1200;
  const ctx=canvas.getContext("2d")!;
  const im=ctx.createImageData(972,1200);
  const palette:Record<number,number[]>={10:[24,102,73],20:[140,184,110],30:[140,184,110],40:[225,200,124],80:[133,189,212],90:[97,174,158]};
  let pos=0,green=0;
  for(let i=0;i<runs.length;i+=2){
    const n=runs[i],c=runs[i+1],rgb=palette[c];
    if([10,20,30].includes(c))green+=n;
    if(rgb)for(let k=pos;k<pos+n;k++){
      im.data[4*k]=rgb[0];im.data[4*k+1]=rgb[1];im.data[4*k+2]=rgb[2];im.data[4*k+3]=255;
    }
    pos+=n;
  }
  if(pos!==972*1200)throw Error("Invalid raster size");
  ctx.putImageData(im,0,0);
  return {src:canvas.toDataURL(),percent:(100*green/pos).toFixed(1)};
}

export default function CityAtlas(){
  const [en,setEn]=useState(location.search.includes("lang=en"));
  const t=(th:string,eng:string)=>en?eng:th;
  const [mode,setMode]=useState<Mode>("figure");
  const [data,setData]=useState<Partial<Data>>({});
  const [error,setError]=useState(false);
  const [retry,setRetry]=useState(0);
  const [origin,setOrigin]=useState<Point>(center);
  const [zoom,setZoom]=useState(2);
  const [compare,setCompare]=useState(false);
  const {overlay,failed}=useAtlasFlood(compare);
  const sample=overlay?.sample(origin);
  const [lon,lat]=atlasCoordinates(origin);
  const focus=origin;
  const layer=mode==="lynch"?"base":mode;
  useEffect(()=>{
    document.title="NST · "+(en?"Urban atlas":"ผังเมืองนครศรีฯ");
    document.documentElement.lang=en?"en":"th";
  },[en]);
  useEffect(()=>{
    const controller=new AbortController();
    setError(false);
    for(const key of new Set(["base","cells",layer] as const)){
      if(data[key])continue;
      fetch("/geo/nst/atlas/"+key+".json",{signal:controller.signal})
        .then(r=>{if(!r.ok)throw Error(key);return r.json()})
        .then(value=>{if(!controller.signal.aborted)setData(prev=>({...prev,[key]:value}))})
        .catch(()=>{if(!controller.signal.aborted)setError(true)});
    }
    return ()=>controller.abort();
  },[layer,retry]);
  const base=data.base;
  const green=useMemo(()=>data.green&&vegetation(data.green),[data.green]);
  const figure=useMemo(()=>data.figure?.join(""),[data.figure]);
  const streets=useMemo(()=>heat.map((_,i)=>data.syntax?.filter(([,score])=>
    [17,35,72,116].filter(n=>score>=n).length===i).map(([line])=>line).join("")),[data.syntax]);
  const route=useMemo(()=>mode==="walk"&&data.walk?walk(data.walk,origin):null,[data.walk,origin,mode]);
  const routePath=useMemo(()=>route?.segments.map(([a,b])=>"M"+a+"L"+b).join(""),[route]);
  const radius=5550/zoom;
  const x=zoom===1?4460:Math.min(8921-radius,Math.max(radius,focus[0]));
  const y=zoom===1?5530:Math.min(11060-radius,Math.max(radius,focus[1]));
  const index=modes.indexOf(mode);
  const scale=zoom>=4?250:zoom===2?500:1000;
  const col=Math.floor(origin[0]/500),row=Math.floor(origin[1]/500);
  const cell=col<17&&row<22?data.cells?.[row*17+col]:undefined;
  // The builder emits one M followed by space-separated x,y vertices per road.
  // Keep the selected-cell statistic distinct from the shared-vertex count.
  const reach=useMemo(()=>{
    if(mode!=="syntax"||!data.syntax||!cell)return null;
    const scores=data.syntax.filter(([line])=>line.slice(1).split(" ").some(vertex=>{
      const [px,py]=vertex.split(",").map(Number);
      return Math.floor(px/500)===col&&Math.floor(py/500)===row;
    })).map(([,score])=>score);
    return scores.length?[Math.min(...scores),Math.max(...scores)]:[];
  },[mode,data.syntax,cell,col,row]);
  const ready=base&&data[layer];
  const lynch=mode==="lynch",walking=mode==="walk";
  const legend:[string,string][][]=[
    [[ink,t("อาคาร","Footprints")],["#f8f7f1",t("นอกอาคาร","Outside footprints")]],
    [["#186649",t("ไม้ยืนต้น","Trees")],["#8cb86e",t("หญ้าและพุ่มไม้","Grass & shrubs")],["#e1c87c",t("พืชไร่","Crops")],["#61ae9e",t("พื้นที่ชุ่มน้ำ","Wetlands")]],
    heat.map((c,i)=>[c,["0–16","17–34","35–71","72–115","116+"][i]]),
    [[ink,t("เส้นทาง","Paths")],[blue,t("ขอบน้ำ","Water edges")],[red,t("จุดรวมคน","Nodes")],["#87569f",t("จุดหมายตา","Landmarks")]],
    [[red,t("ระยะที่เดินถึง","Reachable streets")],[blue,t("บริการ","Services")]]
  ];
  const notes=[
    t("OSM และ Microsoft ในเขตเทศบาลและแนวสำรวจทางตะวันออก พื้นที่ว่างอาจสำรวจไม่ครบ","OSM with Microsoft infill in the municipality and eastern survey area. Gaps may be unmapped."),
    t("สัดส่วนต้นไม้ พุ่มไม้ และหญ้าทั้งกรอบศึกษา ปี 2021 รวมที่เอกชน ไม่รวมพืชไร่และพื้นที่ชุ่มน้ำ","Trees, shrubs and grass across the full study frame in 2021. Includes private land. Excludes crops and wetlands."),
    t("ตัวชี้วัดจาก OSM นับช่วงถนนอื่นที่เชื่อมถึงภายใน 3 ขั้น ผ่านจุดร่วมในแผนที่ ผลขึ้นกับการแบ่งช่วงถนน","OSM connectivity proxy (R3). Count of other road features within three shared-vertex steps. Sensitive to road segmentation."),
    t("เส้นทางจากถนนหลัก ขอบจากลำน้ำ จุดรวมจากตลาดและสถานี จุดหมายตาจากแหล่งมรดก ยังไม่มีขอบเขตย่านจากคนในพื้นที่","Paths follow main roads, edges follow waterways. Markets and stations represent nodes, heritage sites mark landmarks. Districts need resident mapping."),
    t("เดิน 4.5 กม./ชม. จากจุดถนน OSM ในรัศมี 150 ม. ไม่รวมระยะเข้าถนนและถนน trunk โครงข่ายอาจขาดช่วง ยังไม่ตรวจทางข้ามหรือสิ่งกีดขวาง","4.5 km/h from the nearest OSM vertex within 150 m. Approach gap and trunk roads excluded. Links may be missing. Crossings and barriers unverified.")
  ];
  const places=(base?.places??[]).filter(p=>lynch?p[2]!=="service":p[2]==="service");
  const nearest=places.slice().sort((a,b)=>distance([a[0],a[1]],origin)-distance([b[0],b[1]],origin)).slice(0,3);
  const choose=(point:Point)=>setOrigin(point);
  const options:Point[]=[center,[5076,6927],...(base?.places??[]).map(([px,py]):Point=>[px,py])];
  const selected=options.findIndex(([px,py])=>px===origin[0]&&py===origin[1]);
  const title=(en?names:thai)[index];
  const floodText=failed?t("โหลดไม่สำเร็จ ลองปิดแล้วเปิดใหม่","Unavailable. Toggle to retry."):
    !overlay?t("กำลังโหลด…","Loading…"):sample==="detected"?t("ตรวจพบน้ำท่วม","Flood detected"):
    sample==="clearPixel"?t("ไม่พบสัญญาณน้ำท่วมในภาพ","No flood detected in image"):
    t("ไม่มีข้อมูลที่ตีความได้","No usable coverage");
  const metric=[data.figure?.length.toLocaleString()+" "+t("แนวขอบอาคาร","footprint rings"),green?.percent+"%",data.syntax?.length.toLocaleString()+" "+t("ช่วงถนน","road features"),places.length+" "+t("จุด","sites"),route?(route.metres/1000).toFixed(2)+" "+t("กม. รวมทุกสาย","km total streets")+" · "+t("ห่างถนน","Road gap")+" "+Math.round(route.gap)+" m":t("ไม่พบจุดถนนในระยะ 150 ม.","No road vertex within 150 m")][index];
  return <main className="urban" lang={en?"en":"th"}>
    <header><a href="/">← NST</a><h1>{t("นครศรีธรรมราช · ผังเมือง","Nakhon Si Thammarat · Urban atlas")}</h1>
      <button onClick={()=>setEn(!en)}>{en?"ไทย":"EN"}</button></header>
    <nav>{modes.map((m,i)=><button key={m} aria-pressed={m===mode} onClick={()=>setMode(m)}>{(en?names:thai)[i]}</button>)}</nav>
    <div className="urban-body">
      <div className="urban-map">
        {error?<button onClick={()=>setRetry(r=>r+1)}>{t("โหลดไม่สำเร็จ · ลองใหม่","Load failed · Retry")}</button>:!ready||!base?<p>{t("กำลังเปิดผัง…","Loading…")}</p>:
        <svg role="img" aria-label={title} aria-describedby="atlas-summary atlas-move" tabIndex={0}
          onKeyDown={e=>{
            const arrows:Record<string,Point>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
            if(e.altKey||e.metaKey||e.ctrlKey||!arrows[e.key])return;
            e.preventDefault();
            const [dx,dy]=arrows[e.key],step=e.shiftKey?1:100;
            choose([Math.max(0,Math.min(8921,origin[0]+dx*step)),Math.max(0,Math.min(11060,origin[1]+dy*step))]);
          }} viewBox={[x-radius,y-radius,radius*2,radius*2].join(" ")}
          onClick={e=>{
            const matrix=e.currentTarget.getScreenCTM();
            if(!matrix)return;
            const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
            if(p.x>=0&&p.x<=8921&&p.y>=0&&p.y<=11060)choose([p.x,p.y]);
          }}>
          {mode==="green"&&green&&<image href={green.src} width="8921" height="11060" preserveAspectRatio="none"/>}
          {mode==="figure"&&<path d={figure} fill={ink} fillRule="evenodd"/>}
          <g fill="none" strokeLinejoin="round" strokeLinecap="round">
            {mode!=="figure"&&<path d={base.roads} stroke={mode==="green"?"#fff":"#747e7a"} strokeWidth={9/zoom}/>}
            <path d={base.water} stroke={lynch?blue:"#39798d"} strokeWidth={(lynch?32:14)/zoom}/>
            {lynch&&<path d={base.main} stroke={ink} strokeWidth={28/zoom}/>}
            {mode==="syntax"&&streets.map((d,i)=><path key={i} d={d} stroke={heat[i]} strokeWidth={(15+i*6)/zoom}/>)}
            {overlay&&<image href={overlay.src} {...overlay.bounds} preserveAspectRatio="none" style={{imageRendering:"pixelated"}}/>}
            {route&&<path d={routePath} stroke="white" strokeWidth={72/zoom}/>}
            {route&&<path d={routePath} stroke={red} strokeWidth={46/zoom}/>}
            <path d={base.boundary} stroke="#586768" strokeDasharray="55 42" strokeWidth={15/zoom}/>
          </g>
          {(lynch||walking)&&places.map(([px,py,k,th,eng],i)=><circle key={i} cx={px} cy={py} r={78/zoom} stroke="white" strokeWidth={20/zoom}
            fill={k==="node"?red:k==="service"?blue:"#87569f"}><title>{en?eng:th}</title></circle>)}
          {walking&&route&&<circle cx={route.start[0]} cy={route.start[1]} r={95/zoom} fill={ink} stroke="white" strokeWidth={35/zoom}/>}
          {cell&&<g fill="none" strokeWidth={33/zoom}>
            <rect x={col*500} y={row*500} width="500" height="500" stroke="white"/>
            <rect x={col*500} y={row*500} width="500" height="500" stroke={red} strokeDasharray="42 23"/>
          </g>}
          <g transform={`translate(${origin[0]} ${origin[1]}) scale(${1/zoom})`}>
            <path d="M-210 0H210M0 -210V210" stroke="white" strokeWidth={100}/>
            <path d="M-210 0H210M0 -210V210" stroke={ink} strokeWidth={50}/>
          </g>
          <g transform={'translate('+(x-radius*.91)+' '+(y+radius*.91)+')'}>
            <rect x={-40/zoom} y={-320/zoom} width={scale+80/zoom} height={370/zoom} fill="#fff"/>
            <text x={scale/2} y={-85/zoom} textAnchor="middle" fontSize={200/zoom}>{scale} m</text>
            <path d={'M0 0H'+scale} stroke={ink} strokeWidth={28/zoom}/>
          </g>
        </svg>}
        <div className="urban-controls"><button disabled={zoom===1} onClick={()=>setZoom(zoom/2)} aria-label={t("ย่อ","Zoom out")}>−</button>
          <button onClick={()=>setZoom(1)}>{t("ทั้งเมือง","Fit city")}</button>
          <button disabled={zoom===8} onClick={()=>setZoom(zoom*2)} aria-label={t("ขยาย","Zoom in")}>+</button></div>
      </div>
      <aside>
        <label className="urban-point">{t("จุดที่เลือก","Selected point")}
          <select value={selected} onChange={e=>choose(options[Number(e.target.value)])}>
            {selected===-1&&<option value="-1" disabled>{t("จุดบนผัง","Map point")}</option>}
            <option value="0">{t("กลางเมือง","City centre")}</option>
            <option value="1">{t("ตัวอย่างน้ำท่วม 2024","2024 flood example")}</option>
            {base?.places.map(([,,,th,eng],i)=><option key={i} value={i+2}>{en?eng:th}</option>)}
          </select>
        </label>
        <label className="urban-compare"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/>
          {t("เทียบน้ำท่วม · 16 ธ.ค. 2024","Compare floods · 16 Dec 2024")}</label>
        <div id="atlas-summary" role="status" aria-atomic="true">
          <h2>{title} <small>↑ N</small></h2>
          <p>＋ {lat.toFixed(5)}° N · {lon.toFixed(5)}° E</p>
          {compare&&<b>{t("ภาพย้อนหลัง","Historical image")} · {floodText}</b>}
          {ready&&!error&&<strong>{metric}</strong>}
          {(walking||compare)&&<p className="urban-warning">{t("แบบจำลองนี้ไม่ยืนยันว่าเดินผ่านได้เมื่อน้ำท่วม","This model cannot confirm flood passability.")}</p>}
        {cell&&<div className="urban-cell">
          <b>{t("กรอบที่เลือก","Selected square")} · 500 × 500 m</b>
          {reach&&<p>{t("ค่า R3 ของถนนที่มีจุดในกรอบ","R3 for roads with vertices here")} · {reach.length?reach.join("–"):t("ไม่มีตัวอย่าง","No sample")}</p>}
          <dl>{[t("พืชพรรณ 2021","Vegetation 2021"),t("อาคารที่ทำแผนที่","Mapped footprints"),t("จุดร่วมถนน","Shared road vertices")].map((label,i)=>
            <div key={label}><dt>{label}</dt><dd>{cell[i]}{i===0?"%":""}</dd></div>)}</dl>
        </div>}
        {!cell&&data.cells&&<p>{t("นอกกรอบสรุป","Outside complete summary squares")}</p>}
        </div>
        <div className="urban-key">{legend[index].map(([color,label])=><span key={label}><i style={{background:color}}/>{label}</span>)}
          {overlay&&<span><i style={{background:"#0044b0"}}/>{t("ตรวจพบน้ำท่วม","Flood detection")}</span>}
        </div>
        {overlay&&<p><a href={overlay.source.sourceUrl}>Sentinel-1 · Copernicus GFM ↗</a> · {t("ภาพแสดงผล 40 ม. ไม่รวมพื้นที่ปิดบังและแหล่งน้ำอ้างอิง","40 m display grid. Masked areas and reference water excluded.")}</p>}
        <p>{notes[index]}</p>
        <p id="atlas-move">{t("แตะผังหรือใช้ปุ่มลูกศรบนผังเพื่อเลื่อนจุดครั้งละ 100 ม. กด Shift ร่วมเพื่อเลื่อน 1 ม.","Tap or use arrow keys on the map to move 100 m. Hold Shift for 1 m.")} · {t("เส้นประคือเขตเทศบาล","Dashed municipal limit")}</p>
        {(lynch||walking)&&<section>{t("จุดใกล้เคียงตามระยะตรง","Nearby by straight-line distance")}{nearest.map(([px,py,,th,eng],i)=><button key={i} onClick={()=>choose([px,py])}>{en?eng:th} ↗</button>)}</section>}
        <footer><a href={en?"/city-compare?lang=en":"/city-compare"}>{t("เทียบสถานีน้ำ","Compare gauges")} ↗</a><a href="/flood-map">{t("แผนที่น้ำท่วม","Flood map")} ↗</a></footer>
        <small><a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · Microsoft Global ML Building Footprints · <a href="https://esa-worldcover.org/en/data-access">© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) · CC BY 4.0</a></small>
      </aside>
    </div>
  </main>
}
