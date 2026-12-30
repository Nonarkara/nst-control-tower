import {useEffect,useState} from "react";
import {atlasBounds,displayPixel,floodClass} from "../lib/cityAtlasFlood";
import {floodAssets,validHistoryDataset,type RasterHistory} from "../lib/floodMapEvidence";

// Pin this acquisition because display colours and the example point belong to it.
const id="ENSEMBLE_FLOOD_20241216T113554_VV_AS020M_E048N003T3";
async function load(signal:AbortSignal){
  const response=await fetch(floodAssets+"/history-v1.json",{signal});
  if(!response.ok)throw Error("history");
  const {datasets}=await response.json();
  const source:RasterHistory=datasets.find((d:RasterHistory)=>d?.id===id);
  if(!validHistoryDataset(source)||source.image!==id+".png")throw Error("acquisition");
  const image=new Image();
  image.src=floodAssets+"/history/"+source.image;
  const cancel=()=>image.removeAttribute("src");
  signal.addEventListener("abort",cancel,{once:true});
  try{await image.decode()}finally{signal.removeEventListener("abort",cancel)}
  signal.throwIfAborted();
  // Crop on whole pixel boundaries so the displayed grid and keyboard
  // readout share the original registration without resampling.
  const full=atlasBounds(source.bbox);
  const dx=full.width/image.naturalWidth,dy=full.height/image.naturalHeight;
  const left=Math.max(0,Math.floor(-full.x/dx)),top=Math.max(0,Math.floor(-full.y/dy));
  const w=Math.min(image.naturalWidth,Math.ceil((8921-full.x)/dx))-left;
  const h=Math.min(image.naturalHeight,Math.ceil((11060-full.y)/dy))-top;
  if(w<=0||h<=0)throw Error("coverage");
  const bounds={x:full.x+dx*left,y:full.y+dy*top,width:w*dx,height:h*dy};
  const canvas=document.createElement("canvas");
  canvas.width=w;
  canvas.height=h;
  const ctx=canvas.getContext("2d")!;
  ctx.drawImage(image,left,top,w,h,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h);

  // Make detections dark blue for contrast on the pale basemap.
  const classes=new Uint8Array(w*h);
  for(let i=0;i<classes.length;i++){
    const alpha=classes[i]=pixels.data[4*i+3];
    if(alpha===248)pixels.data.set([0,68,176,235],4*i);
    else if(alpha!==0&&alpha!==70)throw Error("palette");
  }
  ctx.putImageData(pixels,0,0);
  return {source,bounds,src:canvas.toDataURL(),sample(point:[number,number]){
    const pixel=displayPixel(point,bounds,w,h);
    return pixel?floodClass(classes[pixel[1]*w+pixel[0]]):"unknown";
  }};
}

export function useAtlasFlood(enabled:boolean){
  const [overlay,setOverlay]=useState<Awaited<ReturnType<typeof load>>>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!enabled||overlay)return;
    const controller=new AbortController();
    setFailed(false);
    const timer=setTimeout(()=>controller.abort(),12000);
    let active=true;
    load(controller.signal).then(result=>{if(active)setOverlay(result)})
      .catch(()=>{if(active)setFailed(true)})
      .finally(()=>clearTimeout(timer));
    return ()=>{active=false;clearTimeout(timer);controller.abort()};
  },[enabled,overlay]);
  return {overlay:enabled?overlay:undefined,failed};
}
