import type { Point } from "./cityWalk";
import type { RasterHistory } from "./floodMapEvidence";

// Inverse of scripts/build-city-atlas.py. The display grid is lon/lat, north up.
export function atlasCoordinates([x,y]:Point):Point {
  return [99.909+x/110130,8.47-y/110600];
}

export function atlasBounds([west,south,east,north]:RasterHistory["bbox"]) {
  return {x:(west-99.909)*110130,y:(8.47-north)*110600,
    width:(east-west)*110130,height:(north-south)*110600};
}

export function displayPixel([x,y]:Point, bounds:ReturnType<typeof atlasBounds>, w:number,h:number):Point|null {
  const col=Math.floor((x-bounds.x)*w/bounds.width);
  const row=Math.floor((y-bounds.y)*h/bounds.height);
  return col>=0&&row>=0&&col<w&&row<h ? [col,row] : null;
}

// Palette of the reviewed 16 Dec 2024 GFM display PNG. Never infer
// dry ground from masked pixels, reference water or unknown encodings.
export function floodClass(alpha:number){
  return alpha===248?"detected":alpha===70?"clearPixel":"unknown";
}
