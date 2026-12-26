import {PDFDocument,PDFDict,PDFName} from 'pdf-lib'
export const LIMIT = 100*1024*1024
export async function inspect(bytes) {
  if(bytes.length>LIMIT) throw Error('Choose a PDF smaller than 100 MB.')
  if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-')) throw Error('This is not a PDF file.')
  let pdf
  try {pdf=await PDFDocument.load(bytes,{updateMetadata:false})} catch(e) {throw Error(/encrypt|password/i.test(e.message)?'This PDF is locked. Choose an unlocked copy.':'This PDF could not be read.')}
  const n=PDFName.of
  if(pdf.context.enumerateIndirectObjects().some(([,x])=> x instanceof PDFDict && (x.has(n('ByteRange'))||String(x.get(n('Type')))==='/Sig'||String(x.get(n('FT')))==='/Sig'))) throw Error('Choose an unsigned PDF without signature fields.')
  if(!pdf.getPageCount()||pdf.getPageCount()>500) throw Error('Choose a PDF with 1 to 500 pages.')
  return pdf
}
// Each comma-delimited range is one output in ranges mode.
// Within an extracted PDF preserve original document order, not input order.
export function plan(mode,input,count){
  if(mode==='pages') return Array.from({length:count},(_,i)=>[i])
  if(mode==='every'){
    const raw=String(input??'').trim()
    if(!/^\d+$/.test(raw)) throw Error('Enter a whole number between 1 and '+count+'.')
    const n=Number(raw)
    if(n<1 || n>count) throw Error('Enter a whole number between 1 and '+count+'.')
    const groups=[]
    for(let i=0;i<count;i+=n){
      const group=[]
      for(let j=i;j<Math.min(i+n,count);j++)group.push(j)
      groups.push(group)
    }
    return groups
  }
  const seen=new Set(), groups=[]
  for(const token of input.split(',')){
    const match=/^\s*(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(token)
    if(!match)throw Error('Use page numbers or ranges, for example 1-3, 5.')
    const a=Number(match[1]), b=Number(match[2]??match[1])
    if(a<1 || b>count || b<a) throw Error('Choose ascending ranges between 1 and '+count+'.')
    const group=[]
    for(let i=a-1;i<b;i++){if(seen.has(i))throw Error('Page '+(i+1)+' appears more than once.');seen.add(i); group.push(i)}
    groups.push(group)
  }
  return mode==='ranges'?groups:[Array.from(seen).sort((a,b)=>a-b)]
}
export async function split(source,groups,progress=()=>{}){
 const results=[]; let bytes=0
 for(const [i,group] of groups.entries()){
  const out=await PDFDocument.create()
  for(const page of await out.copyPages(source,group))out.addPage(page)
  const data=await out.save(); bytes+=data.length
  if(bytes>160*1024*1024)throw Error('The combined output is too large. Try smaller ranges.')
  results.push(data);progress(i+1,groups.length)
  if(i%4===0)await new Promise(r=>setTimeout(r,0))
 }
 return results
}
