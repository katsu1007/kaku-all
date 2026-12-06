const METERS_PER_UNIT = new Map([[1,0.0254],[2,0.3048],[4,0.001],[5,0.01],[6,1]]);
const FURNITURE_LAYER = /furn|furniture|desk|chair|table|shelf|cabinet|fixture|家具|机|椅子|棚|什器|備品/i;
const WALL_LAYER = /wall|partition|room|space|area|boundary|区画|間仕切|壁|室|部屋/i;
const LIMITS = Object.freeze({ minAreaM2: 1.5, maxAreaM2: 1500, maxAspectRatio: 8, minCompactness: 0.015, maxVertices: 32, maxCandidates: 300 });

function intersects(a,b,c,d) {
  const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const x1=cross(a,b,c),x2=cross(a,b,d),x3=cross(c,d,a),x4=cross(c,d,b);
  return x1*x2<0 && x3*x4<0;
}
function selfIntersects(points) {
  for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) {
    if(j===i || j===(i+1)%points.length || i===(j+1)%points.length) continue;
    if(intersects(points[i],points[(i+1)%points.length],points[j],points[(j+1)%points.length])) return true;
  }
  return false;
}
function metrics(entity, metersPerUnit) {
  const points = entity.points;
  if (!Array.isArray(points) || points.length < 3 || points.length > LIMITS.maxVertices || points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || (p.bulge ?? 0) !== 0)) return null;
  let twiceArea = 0, perimeter = 0, minX=Infinity, maxX=-Infinity, minY=Infinity, maxY=-Infinity;
  for (let i=0;i<points.length;i++) {
    const a=points[i], b=points[(i+1)%points.length];
    twiceArea += a.x*b.y-b.x*a.y; perimeter += Math.hypot(b.x-a.x,b.y-a.y);
    minX=Math.min(minX,a.x); maxX=Math.max(maxX,a.x); minY=Math.min(minY,a.y); maxY=Math.max(maxY,a.y);
  }
  const areaM2=Math.abs(twiceArea)*0.5*metersPerUnit**2, perimeterM=perimeter*metersPerUnit;
  const width=(maxX-minX)*metersPerUnit, height=(maxY-minY)*metersPerUnit;
  const aspectRatio=Math.max(width,height)/Math.max(Math.min(width,height),1e-9);
  const compactness=perimeterM ? 4*Math.PI*areaM2/(perimeterM**2) : 0;
  return {areaM2,perimeterM,aspectRatio,compactness,points,widthM:width,heightM:height};
}

/** Conservative review-only filtering. DXF INSUNITS is a declaration, not verified scale. */
export function classifyRoomBoundaryCandidates(entities, unitsCode) {
  const metersPerUnit=METERS_PER_UNIT.get(unitsCode);
  if (!metersPerUnit) return { candidates:[], excluded:[], unitsKnown:false, truncated:false, limits:LIMITS };
  const candidates=[], excluded=[];
  let considered=0;
  for (const entity of entities ?? []) {
    if (entity.type!=='LWPOLYLINE' || !entity.closed) continue;
    considered++;
    const layer=String(entity.layer ?? '0');
    let reason='';
    const m=metrics(entity,metersPerUnit);
    if (FURNITURE_LAYER.test(layer)) reason='家具・設備らしいレイヤー名';
    else if (m && selfIntersects(m.points)) reason='輪郭が自己交差している';
    else if (!m) reason='頂点数・座標・円弧の条件外';
    else if (m.areaM2<LIMITS.minAreaM2 || m.areaM2>LIMITS.maxAreaM2) reason='想定範囲外の面積';
    else if (m.aspectRatio>LIMITS.maxAspectRatio) reason='細長すぎる輪郭';
    else if (m.compactness<LIMITS.minCompactness) reason='極端に複雑または細長い輪郭';
    if (reason) {
      if (excluded.length<LIMITS.maxCandidates) excluded.push({layer,reason,areaM2:m?.areaM2 ?? null});
      continue;
    }
    const score=Math.min(100,50+(WALL_LAYER.test(layer)?25:0)+(m.aspectRatio<=5?10:0)+(m.compactness>=0.12?10:0)+(m.areaM2>=4?5:0));
    if (candidates.length<LIMITS.maxCandidates) candidates.push({index:candidates.length+1,layer,...m,score,status:'candidate_not_ground_truth',source:entity.source ?? 'closed_lwpolyline',pointsM:m.points.map(p=>({x:p.x*metersPerUnit,y:p.y*metersPerUnit}))});
  }
  const omittedCount=Math.max(0,considered-candidates.length-excluded.length);
  return {candidates,excluded,unitsKnown:true,truncated:omittedCount>0,omittedCount,limits:LIMITS};
}
