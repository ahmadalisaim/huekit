import {PDFArray,PDFDict,PDFDocument,PDFInvalidObject,PDFName,PDFRawStream} from 'pdf-lib'
// The original bytes, not a pdf-lib serialization, are passed to QPDF.
const locked='Already encrypted PDFs are left untouched. Choose an unprotected original.'
const signed='Signed PDFs and signature forms are left untouched. Choose an unsigned original.'
const invalid='This PDF could not be safely processed. No copy was created.'
async function preflight(bytes){
 let doc
 try{doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true})}catch(e){return e?.name==='EncryptedPDFError'||/encrypted/i.test(e?.message||'')?locked:invalid}
 if(doc.isEncrypted||doc.context.trailerInfo.Encrypt)return locked
 const todo=doc.context.enumerateIndirectObjects().map(([,o])=>o),seen=new Set(),key=PDFName.of
 if(!doc.getPageCount()||todo.length>100000)return invalid
 while(todo.length){const o=todo.pop();if(!o||seen.has(o))continue;seen.add(o);if(seen.size>350000||o instanceof PDFInvalidObject)return invalid
 if(o instanceof PDFRawStream){todo.push(o.dict);continue}
 if(o instanceof PDFDict){if(o.has(key('ByteRange'))||o.has(key('Perms'))||[o.lookup(key('Type')),o.lookup(key('FT'))].some(n=>n===key('Sig')||n===key('DocTimeStamp')))return signed;for(const value of o.values())todo.push(value)}
 if(o instanceof PDFArray)for(const value of o.asArray())todo.push(value)
 }return null
}
self.onmessage=async({data:{file,password,engine,permissions,ownerPassword}})=>{
 try{
 if(!file?.size||file.size>30_000_000||typeof password!=='string'||password.trim().length<8||/[\x00-\x1f\x7f]/.test(password)||new TextEncoder().encode(password).length>127||new URL(engine).origin!==self.location.origin)throw Error()
 const bytes=new Uint8Array(await file.arrayBuffer());
 const {encrypt,run}=await import(/* @vite-ignore */engine)
 const probe=await run(['--is-encrypted','input.pdf'],{'input.pdf':bytes});if(probe.exitCode===0){self.postMessage({error:locked});return}
 const refusal=await preflight(bytes)
 if(refusal){self.postMessage({error:refusal});return}
 if(permissions && (typeof ownerPassword!=='string'||ownerPassword===password||ownerPassword.trim().length<8||/[\x00-\x1f\x7f]/.test(ownerPassword)||new TextEncoder().encode(ownerPassword).length>127)){self.postMessage({error:'Restricted permissions require a separate owner password of at least 8 characters.'});return}
 const owner=permissions?ownerPassword:Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')
 const result=await encrypt(bytes,{userPassword:password,ownerPassword:owner,permissions})
 if(result.warnings.length||!result.bytes.length)throw Error()
 const test=await run(['--requires-password','input.pdf'],{'input.pdf':result.bytes})
 if(test.exitCode!==0)throw Error()
 self.postMessage({output:result.bytes.buffer},[result.bytes.buffer])
 }catch{self.postMessage({error:invalid})}
}
