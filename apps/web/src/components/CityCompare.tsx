import {useEffect, useMemo, useState} from "react";
import type {FeatureCollection, LineString, MultiLineString, Polygon} from "geojson";
import {isCurrentObservation,type RainfallStation,type WaterGauge} from "@nst/shared";
import {useFeed,type FeedState} from "../hooks/useFeed";
import {API_BASE} from "../lib/apiBase";
import {cityArea, measurements, pixels} from "../lib/cityCompare";
import {gaugeObservationTime,gaugeSource} from "../lib/gaugeReading";
import "../styles/city-compare.css";

type Shapes = FeatureCollection<LineString | MultiLineString | Polygon>[];
type Reading = ReturnType<typeof measurements>;
const fmt = (n:number|null) => n == null ? "—" : n.toLocaleString("en-GB",{maximumFractionDigits:2});
const names = ["roads","waterways","boundary"];
const stamp = (s:string|undefined,en:boolean) => s && Number.isFinite(Date.parse(s)) ? gaugeObservationTime(s,en?"en":"th")+" ICT" : "—";

function StationMap({point,zoom,photo,shapes,failed,en}:{
  point:WaterGauge; zoom:number; photo:boolean; shapes:Shapes; failed:()=>void; en:boolean;
}) {
  const {lat,lng} = point;
  const [cx,cy] = pixels(point,zoom);
  const tiles = [];
  for(let x=Math.floor((cx-280)/256);x<=Math.floor((cx+280)/256);x++){
    for(let y=Math.floor((cy-224)/256);y<=Math.floor((cy+224)/256);y++){
      tiles.push(<image key={zoom+"-"+x+"-"+y} x={x*256-cx} y={y*256-cy} width="256.6" height="256.6"
        onError={failed} href={`https://services.arcgisonline.com/arcgis/rest/services/World_Imagery/MapServer/tile/${zoom}/${y}/${x}`}/>);
    }
  }
  const paths = useMemo(()=>shapes.map(collection=>collection.features.flatMap(({geometry})=>
    geometry.type==="LineString" ? [geometry.coordinates] : geometry.coordinates
  ).map(ring=>{
    const coords=ring.map(([lng,lat])=>pixels({lng,lat},zoom));
    if(!coords.some(([x,y])=>Math.abs(x-cx)<600 && Math.abs(y-cy)<520))return "";
    return "M"+coords.map(([x,y])=>(x-cx).toFixed(1)+","+(y-cy).toFixed(1)).join("L");
  }).join("")),[cx,cy,zoom,shapes]);
  const metres = zoom===14?1000:zoom===15?500:250;
  const length = metres*256*2**zoom/(40075016.686*Math.cos(lat*Math.PI/180));
  return <div className="cc-map">
    <svg viewBox="-280 -224 560 448" role="img" aria-label={point.name+" · "+lat.toFixed(4)+", "+lng.toFixed(4)}>
      {photo && <g>{tiles}</g>}
      <g fill="none" strokeLinejoin="round" strokeLinecap="round">
        {!photo && <path d={paths[0]} stroke="#48525b" strokeWidth="1.8"/>}
        <path d={paths[1]} stroke={photo?"#91dbff":"#5098ba"} opacity={photo ? .65 : 1} strokeWidth={photo?1.6:3}/>
        <path d={paths[2]} stroke="#e1e7e4" strokeWidth="1.8" strokeDasharray="6 7"/>
        <circle r="18" stroke="#101315" strokeWidth="5"/>
        <circle r="18" stroke="currentColor" strokeWidth="3"/>
        <circle r="7" fill="currentColor" stroke="#121212" strokeWidth="2"/>
      </g>
    </svg>
    <span className="cc-north">↑ N</span>
    <span className="cc-code">{point.stationCode || point.id}</span>
    <span className="cc-scale" style={{width:length/560*100+"%"}}>{metres} m</span>
    {!photo && !paths.some(Boolean) && <span className="cc-missing">{en?"Basemap unavailable":"ไม่มีแผนที่ฐาน"}</span>}
  </div>;
}

function Locator({shapes,pair,en}:{shapes:Shapes;pair:Reading[];en:boolean}) {
  const [a,b]=pair.map(row=>pixels(row.station,12));
  const cx=(a[0]+b[0])/2, cy=(a[1]+b[1])/2;
  const scale=Math.max(0.7,Math.abs(a[0]-b[0])/210,Math.abs(a[1]-b[1])/90);
  const paths=useMemo(()=>shapes.slice(1).map(collection=>collection.features.flatMap(({geometry})=>
    geometry.type==="LineString"?[geometry.coordinates]:geometry.coordinates
  ).map(line=>"M"+line.map(([lng,lat])=>{
    const [x,y]=pixels({lat,lng},12);
    return ((x-cx)/scale).toFixed(1)+","+((y-cy)/scale).toFixed(1);
  }).join("L")).join("")),[shapes,cx,cy,scale]);
  if(!paths.length)return null;
  const label=en?"Station locations":"ตำแหน่งสถานี";
  return <div className="cc-locator">
    <h2>{label} <small>↑ N</small></h2>
    <svg viewBox="-130 -68 260 136" role="img" aria-label={label}>
      <path d={paths[0]} fill="none" stroke="#42718d" strokeWidth=".85"/>
      <path d={paths[1]} fill="none" stroke="#b8c6d4" strokeDasharray="3 3"/>
      {[a,b].map(([x,y],i)=>{
        const dx=(x-cx)/scale,dy=(y-cy)/scale;
        return <g key={i} data-side={i} fill="var(--station)">
          <circle cx={dx} cy={dy} r="3.5" stroke="#0a0e12"/>
          <text x={dx+(i?10:-10)} y={dy+4} textAnchor="middle" stroke="#0a0e12" strokeWidth="3" paintOrder="stroke" fontSize="13" fontWeight="700">{i?"B":"A"}</text>
        </g>;
      })}
    </svg>
  </div>;
}

function Metric({pair,title,unit,field}:{pair:Reading[];title:string;unit:string;field:"bank"|"hour"|"day"}) {
  const max=Math.max(1,...pair.map(row=>Math.abs(row[field]??0)));
  const signed=field==="bank";
  return <section className="cc-metric">
    <h2>{title} <small>{unit}</small></h2>
    {pair.map((row,i)=>{
      const value=row[field],width=Math.abs(value??0)/max*(signed?50:100);
      return <div key={i} className="cc-measure" data-side={i}>
        <b>{i?"B":"A"}</b>
        <div aria-hidden="true" className={signed?"cc-track cc-zero":"cc-track"}>
          {value!=null && <i style={{left:(signed?(value<0?50-width:50):0)+"%",width:width+"%"}}/>}
        </div>
        <strong>{signed && value!=null && value>0?"+":""}{fmt(value)}</strong>
      </div>
    })}
  </section>;
}

export default function CityCompare(){
  const [en,setEn]=useState(()=>new URLSearchParams(location.search).get("lang")==="en");
  const t=(th:string,english:string)=>en?english:th;
  const [zoom,setZoom]=useState(15);
  const [photo,setPhoto]=useState(true);
  const [failed,setFailed]=useState(false);
  const [shapes,setShapes]=useState<Shapes>([]);
  const [ids,setIds]=useState(["",""]);
  const [now,setNow]=useState(Date.now);
  const water=useFeed<WaterGauge>(API_BASE+"/api/water/gauges",60000,25000);
  const rain=useFeed<RainfallStation>(API_BASE+"/api/water/rain",60000,25000);
  useEffect(()=>{
    document.title="NST · "+(en?"Compare stations":"เปรียบเทียบสถานี");
    document.documentElement.lang=en?"en":"th";
  },[en]);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(Date.now()),30000);
    const refreshClock=()=>setNow(Date.now());
    document.addEventListener("visibilitychange",refreshClock);
    return ()=>{clearInterval(timer);document.removeEventListener("visibilitychange",refreshClock)};
  },[]);
  const [roadsRequested,setRoadsRequested]=useState(false);
  useEffect(()=>{if(!photo)setRoadsRequested(true)},[photo]);
  useEffect(()=>{
    const ctrl=new AbortController();
    const empty:Shapes[number]={type:"FeatureCollection",features:[]};
    names.forEach(async(name,i)=>{
      if(i===0&&!roadsRequested || shapes[i]?.features.length)return;
      try {
        const res=await fetch("/geo/nst/"+name+".geojson",{signal:ctrl.signal});
        if(!res.ok)throw Error(name);
        const layer=await res.json();
        if(!Array.isArray(layer?.features))throw Error(name);
        if(!ctrl.signal.aborted)setShapes(prev=>names.map((_,j)=>j===i?layer:prev[j]??empty));
      }catch{if(!ctrl.signal.aborted)setFailed(true)}
    });
    return ()=>ctrl.abort();
  },[roadsRequested]);
  const sourceLabel=(feed:FeedState<unknown>)=>{
    const name=gaugeSource(feed.source,en?"en":"th");
    if(feed.retained || feed.fallbackTier==="cache")return name+t(" (สำเนาล่าสุด)"," (cached)");
    if(feed.fallbackTier==="loading")return t("กำลังโหลด","Loading");
    if(feed.error || feed.fallbackTier!=="live")return t("ไม่พร้อม","Unavailable");
    return name;
  };
  const gauges=water.data.filter(cityArea);
  const a=gauges.find(g=>g.id===ids[0])??gauges.find(g=>g.stationCode==="X.285")??gauges[0];
  const b=gauges.find(g=>g.id===ids[1] && g!==a)??gauges.find(g=>g.stationCode==="PTTEP3" && g!==a)??gauges.find(g=>g!==a);
  const pair=a&&b?[a,b].map(g=>measurements(g,rain.data,now,water.fallbackTier==="live"&&!water.retained&&!water.error,
    rain.fallbackTier==="live"&&!rain.retained&&!rain.error)):[];
  const imageryFailed=()=>{setPhoto(false);setFailed(true)};
  return <main className="city-compare" lang={en?"en":"th"}>
    <header><a href="/flood-ops">← {t("เฝ้าระวัง","Flood Watch")}</a>
      <h1>{t("นครศรีฯ · เทียบสถานี","NST · Compare stations")}</h1>
      <button onClick={()=>setEn(!en)}>{en?"ไทย":"EN"}</button></header>
    <div className="cc-tools">
      <button aria-pressed={photo} onClick={()=>{setPhoto(true);setFailed(false)}}>{t("ดาวเทียม","Satellite")}</button>
      <button aria-pressed={!photo} onClick={()=>setPhoto(false)}>{t("ถนนและคลอง","Streets & canals")}</button>
      <span>{t("มาตราส่วนเดียวกัน","Same scale")}</span>
      <button aria-label={t("ย่อทั้งคู่","Zoom both out")} disabled={zoom===14} onClick={()=>setZoom(zoom-1)}>−</button>
      <button aria-label={t("ขยายทั้งคู่","Zoom both in")} disabled={zoom===16} onClick={()=>setZoom(zoom+1)}>+</button>
    </div>
    {failed && <p role="status">{t("แผนที่บางชั้นไม่พร้อม","Some map layers are unavailable")}</p>}
    {!pair.length ? <p role="status">{water.fallbackTier==="loading"?t("กำลังโหลดสถานี…","Loading stations…"):t("มีสถานีไม่พอสำหรับเปรียบเทียบ","Insufficient stations for comparison")}</p> :
    <div className="cc-grid">
      {pair.map(({station:g,nearest,waterOK,rainOK},i)=><article key={i} data-side={i}>
        <label><b>{i?"B":"A"}</b><span aria-hidden="true">{g.stationCode || g.id}</span>
          <select aria-label={t("สถานี ","Station ")+(i?"B":"A")} value={g.id} onChange={e=>setIds(i?[pair[0].station.id,e.target.value]:[e.target.value,pair[1].station.id])}>
            {gauges.map(s=><option key={s.id} value={s.id} disabled={s.id===pair[1-i].station.id}>{s.stationCode} · {s.name}</option>)}
          </select></label>
        <StationMap point={g} zoom={zoom} shapes={shapes} photo={photo} failed={imageryFailed} en={en}/>
        <div className="cc-reading">
          <h2>{g.name}</h2>
          <strong>{waterOK?fmt(g.levelMsl):water.fallbackTier==="cache"&&!water.retained&&!water.error&&isCurrentObservation(g.observedAt,now)&&g.levelMsl!=null
            ? <><small>{t("สำเนา","Cached")} </small>{fmt(g.levelMsl)}</>:"—"} <small>m MSL</small></strong>
          <p>{waterOK?t("ระดับน้ำ","Water"):(water.fallbackTier==="live"&&!water.retained&&!water.error?t("น้ำ · ข้อมูลเก่า","Water stale"):t("น้ำ · ไม่ยืนยัน","Water unconfirmed"))} · {stamp(g.observedAt,en)}</p>
          <p>{nearest ? <>{rainOK?t("ฝน","Rain"):(rain.fallbackTier==="live"&&!rain.retained&&!rain.error?t("ฝน · ข้อมูลเก่า","Rain stale"):t("ฝน · ไม่ยืนยัน","Rain unconfirmed"))} · {nearest.r.name} <span style={{whiteSpace:"nowrap"}}>({Math.round(nearest.metres)} m)</span><br/>{stamp(nearest.r.observedAt,en)}</> : t("ไม่มีสถานีฝนในระยะ 500 ม.","No rain station within 500 m")}</p>
        </div>
      </article>)}
      <aside>
        <Metric pair={pair} field="bank" title={t("ระดับน้ำเทียบตลิ่ง","Water relative to bank")} unit="cm"/>
        <Metric pair={pair} field="hour" title={t("ฝน 1 ชั่วโมง","Rain · 1 hour")} unit="mm"/>
        <Metric pair={pair} field="day" title={t("ฝน 24 ชั่วโมง","Rain · 24 hours")} unit="mm"/>
        <p>{t("+ สูงกว่าตลิ่ง · − ต่ำกว่าตลิ่ง","+ above bank · − below bank")}</p>
        <p>{t("— ข้อมูลไม่พร้อม เก่าเกิน 2 ชม. หรือไม่มีค่าตลิ่งยืนยัน","— unavailable, over 2 h old or no confirmed bank reference")}</p>
        <Locator shapes={shapes} pair={pair} en={en}/>
      </aside>
    </div>}
    <footer><button onClick={()=>{water.refetch();rain.refetch()}}>{t("รีเฟรช","Refresh")}</button>
      <span>{t("น้ำ","Water")} · {sourceLabel(water)} / {t("ฝน","Rain")} · {sourceLabel(rain)} · {t("ฝนจากสถานีใกล้สุดใน 500 ม.","Nearest rain gauge within 500 m")} · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>
      {photo&&<> · <a href="https://goto.arcgisonline.com/maps/World_Imagery">Esri World Imagery</a> {t("ภาพอ้างอิง","reference imagery")}</>}</span>
      <a href={en?"/city-atlas?lang=en":"/city-atlas"}>{t("ผังเมือง","Urban atlas")} ↗</a><a href="/flood-map">{t("ภูมิประเทศและน้ำท่วม","Terrain & floods")} →</a></footer>
  </main>
}

