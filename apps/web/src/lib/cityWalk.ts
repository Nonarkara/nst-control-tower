export type Point = [number, number];
export type Network = {points:Point[]; edges:Point[]};
export const distance = (a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1]);

// Bounded shortest-path relaxation. Only shared network vertices connect streets.
export function walk(graph:Network, origin:Point, limit=1125) {
  const {points,edges}=graph;
  const links=points.map(()=>[] as number[]);
  let start=-1, gap=Infinity;
  points.forEach((p,i)=>{
    const d=distance(origin,p);
    if(d<gap){start=i;gap=d}
  });
  const cost=points.map(()=>Infinity);
  if(start<0 || gap>150)return null;
  edges.forEach(([a,b])=>{links[a].push(b);links[b].push(a)});
  cost[start]=0;
  const queue=[start];
  for(let i=0;i<queue.length;i++){
    const a=queue[i];
    for(const b of links[a]){
      const d=cost[a]+distance(points[a],points[b]);
      if(d<=limit && d<cost[b]){cost[b]=d;queue.push(b)}
    }
  }
  let metres=0;
  const segments:Point[][]=[];
  for(const [a,b] of edges){
    const length=distance(points[a],points[b]);
    if(!length)continue;
    const left=Math.max(0,limit-cost[a]), right=Math.max(0,limit-cost[b]);
    metres+=Math.min(length,left+right);
    if(left+right>=length)segments.push([points[a],points[b]]);
    else for(const [from,to,budget] of [[a,b,left],[b,a,right]]){
      if(budget>0)segments.push([points[from],points[from].map((v,k)=>v+(points[to][k]-v)*budget/length) as Point]);
    }
  }
  return {start:points[start],gap,segments,metres};
}
