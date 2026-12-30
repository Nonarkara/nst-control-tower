import {expect,it} from "vitest";
import {atlasBounds,atlasCoordinates,displayPixel,floodClass} from "./cityAtlasFlood";

it("projects the same atlas point into the 16 December 2024 north-up GFM grid",()=>{
  const point:[number,number]=[5076,6927];
  const bounds=atlasBounds([99.62,8.18998217926501,100.22977641486034,8.83]);
  expect(displayPixel(point,bounds,1697,1801)).toEqual([932,1189]);
  expect(atlasCoordinates([0,0])).toEqual([99.909,8.47]);
  expect(atlasCoordinates([8921,11060])[1]).toBeCloseTo(8.37,6);
});
it("keeps out-of-bounds and masked pixels distinct from valid negative detections",()=>{
  const bounds={x:20,y:10,width:300,height:200};
  expect(displayPixel([320,10],bounds,30,20)).toBeNull();
  expect(displayPixel([20,9],bounds,30,20)).toBeNull();
  expect(displayPixel([20,10],bounds,30,20)).toEqual([0,0]);
  expect([0,70,248,255].map(floodClass)).toEqual(["unknown","clearPixel","detected","unknown"]);
});
