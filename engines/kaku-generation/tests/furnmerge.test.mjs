// 家具で割れた区画のまとめ（furnmerge）と引き出しの見分け（typefix の drawerChecker）の形の確かめ
import assert from 'node:assert/strict';
import { mergeByFurniture } from '../js/furnmerge.js';
import { drawerChecker } from '../js/typefix.js';

const sq = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const box = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
// 部屋 0〜6m×0〜4m の外壁。真ん中に机（2.6〜3.4m）があり、机の左右で区画が 0〜2.6・3.4〜6 に割れている
const walls = box(0, 0, 6, 4);
const desk = box(2.6, 0.5, 3.4, 3.5);
const faces = [{ i: 0, poly: sq(0, 0, 2.6, 4), area: 10.4, peri: 13.2 }, { i: 1, poly: sq(3.4, 0, 6, 4), area: 10.4, peri: 13.2 }];
// 机の外と区画の間に 0.5m の床がある＝机の下を通ってつながる
const r = mergeByFurniture({ faces, segs: [...walls, ...desk], clusters: [{ b: [2.6, 0.5, 3.4, 3.5] }] });
assert.equal(r.merged.length, 1, '机の下でつながる2区画は1つにまとまる');
assert.equal(r.faces.length, 1);
assert.ok(r.faces[0].area > 20.8 && r.faces[0].area <= 24.01, '机の下の床が足される（家の広さを超えない）: ' + r.faces[0].area);
// 机と区画の間に壁があればまとめない
const r2 = mergeByFurniture({ faces, segs: [...walls, ...desk, [2.6, 0, 2.6, 4]], clusters: [{ b: [2.6, 0.5, 3.4, 3.5] }] });
assert.equal(r2.merged.length, 0, '壁で仕切られていればまとめない');
// 違う部屋名ならまとめない
const r3 = mergeByFurniture({ faces: [{ ...faces[0], name: '会議室' }, { ...faces[1], name: '事務室' }], segs: [...walls, ...desk], clusters: [{ b: [2.6, 0.5, 3.4, 3.5] }] });
assert.equal(r3.merged.length, 0, '部屋名が違えばまとめない');
// 便器にかかる家具は使わない
const r4 = mergeByFurniture({ faces, segs: [...walls, ...desk], clusters: [{ b: [2.6, 0.5, 3.4, 3.5] }], fixtures: [{ t: 'toilet', b: [2.8, 1, 3.2, 1.6] }] });
assert.equal(r4.merged.length, 0, '便器にかかる家具ではまとめない');

// 引き出し：箱いっぱいの平行な線が 5本以上・間かく 15cm 以下
const B = [0, 0, 0.6, 0.6];
const rows = [0, 0.12, 0.24, 0.36, 0.48, 0.6].map(y => [0, y, 0.6, y]);
assert.equal(drawerChecker([...box(0, 0, 0.6, 0.6), ...rows])(B), true, '引き出しの段');
assert.equal(drawerChecker(box(0, 0, 0.6, 0.6))(B), false, 'ただの四角は引き出しではない');
assert.equal(drawerChecker([...box(0, 0, 0.6, 0.6), ...[0, 0.3, 0.6].map(y => [0, y, 0.6, y])])(B), false, '段が少ない');
console.log('furnmerge ok');
