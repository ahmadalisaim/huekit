import assert from 'node:assert/strict'
import { illustratedTables } from '../tools/pdf-converter/word-ruled-tables.js'

// Deliberately use invented data. Drawing decorations, page boxes and text-only
// columns must never be treated as painted table grids.
const pdf={OPS:{constructPath:1,stroke:2},Util:{applyTransform:()=>{}}}
const vp={transform:[1,0,0,1,0,0]}
const rect=(l,t,r,b)=>[0,l,t,1,r,t,1,r,b,1,l,b,4]
const pg=shapes=>({getOperatorList:async()=>({fnArray:shapes.map(()=>1),argsArray:shapes.map(s=>[2,[s]])})})
const text=(x,y,s)=>({s,x,end:x+4,y,size:6})
const line=(y,...xs)=>({y,size:6,a:xs.map((x,i)=>text(x,y,String(i)))})
const grid=[rect(20,20,48,35),rect(48,20,95,35),rect(20,35,48,50),rect(48,35,95,50)]
const rows=[line(29,23,55),line(44,23,55)]
const read=(shapes,lines)=>illustratedTables(pg(shapes),pdf,vp,1,1,lines)
assert.equal((await read(grid,rows)).get(0).group.length,2)
assert.equal((await read(grid.slice(0,2),rows)).size,0)
assert.equal((await read([rect(10,10,110,60)],rows)).size,0)
assert.equal((await read(grid,[line(29,23,55,120),rows[1]])).size,0)
assert.equal((await read(grid,[line(90,23,55),line(105,23,55)])).size,0)
// A merged text item straddles the actual boundary between two equally spaced
// repeated values. It must remain two cells even when PDF.js joined the runs.
const merged=[line(29,23,55),{y:44,size:6,a:[{s:'X123 X123',x:32,end:65,y:44,size:6}]}]
const split=(await read(grid,merged)).get(0).group[1].cs
assert.deepEqual(split.map(c=>c.map(p=>p.s).join('').trim()),['X123','X123'])
assert.equal((await read(grid,[line(29,23,55),{y:44,size:6,a:[{s:'Unbreakable',x:32,end:65,y:44,size:6}]}])).get(0).group[1].cs.flat().map(p=>p.s).join(''),'Unbreakable')
console.log('Painted grid evidence, missing boundaries, decoration and outside prose passed.')

// Some PDF producers emit beveled or mitered fill polygons instead of lines.
// The merged heading is one painted row, two rows beneath have two cells.
const fake={OPS:{constructPath:1,stroke:2,fill:3},Util:{applyTransform:()=>{}}}
const poly=pts=>[0,...pts[0],...pts.slice(1).flatMap(p=>[1,...p]),4]
const hor=y=>poly([[20,y-.45],[100,y-.45],[99.7,y+.45],[20.3,y+.45]])
const vert=(x,t,b)=>poly([[x-.45,t+.3],[x+.45,t],[x+.45,b-.3],[x-.45,b]])
const bevel=[...Array.from({length:4},(_,i)=>hor(20+i*15)),vert(20,20,65),vert(100,20,65),vert(60,35,65)]
const bevelPage={getOperatorList:async()=>({fnArray:bevel.map(()=>1),argsArray:bevel.map(s=>[3,[s]])})}
const headingAndRows=[{y:29,size:6,a:[text(40,29,'Heading')]},line(44,23,63),line(59,23,63)]
const mergedBevel=await illustratedTables(bevelPage,fake,vp,1,1,headingAndRows)
assert.equal(mergedBevel.size,1)
assert.equal(mergedBevel.get(0).group.length,3)
assert.deepEqual(mergedBevel.get(0).group[0].spans,[{start:0,count:2}])
assert.equal(mergedBevel.diagnostics.unmatchedRuledRegions.length,0)
console.log('Mitered fill-polygon grid and true merged heading passed.')
