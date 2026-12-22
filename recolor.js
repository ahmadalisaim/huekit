import { PDFArray, PDFDict, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'

const key = PDFName.of
const get = (dict, name) => dict?.lookup(key(name))
const decode = stream => decodePDFRawStream(stream).decode()
const spaces = new Map([['/DeviceGray','g'], ['/DeviceRGB','rg'], ['/DeviceCMYK','k']])
const numbers = /^[+-]?(?:\d+\.?\d*|\.\d+)$/

// One code unit per byte, including binary strings and embedded font codes.
function binary(data) {
  let text = ''
  for (let i=0; i<data.length; i+=8192) text += String.fromCharCode(...data.subarray(i,i+8192))
  return text
}

// Read only top-level operators. Strings, arrays, dictionaries, names and
// comments may themselves contain sequences such as "0 g" or "1 0 0 rg".
function* instructions(text) {
  const tokens = /%[^\r\n]*|<<|>>|<[^>]*>|[()[\]<>]|\/[^\s()[\]<>/%\0]*|[^\s()[\]<>/%\0]+/g
  let depth=0, args=[]
  for(let m; (m=tokens.exec(text));){
    const t=m[0]
    if(t.startsWith('%')) continue
    if(t==='('){
      let i=tokens.lastIndex, nesting=1
      while(i<text.length && nesting){
        const ch=text[i++]
        if(ch==='\\') i++
        else if(ch==='(') nesting++
        else if(ch===')') nesting--
      }
      tokens.lastIndex=i
      continue
    }
    if(t==='[' || t==='<<'){depth++;continue}
    if(t===']' || t==='>>'){depth--;continue}
    if(depth || t.startsWith('<')) continue
    if(t.startsWith('/') || numbers.test(t)){args.push(t);continue}
    // Inline image data is not tokenizable as PDF commands. Leave this
    // stream intact instead of guessing where the compressed bytes end.
    if(t==='BI') throw new Error('Inline image')
    yield {op:t,args,start:m.index,end:tokens.lastIndex}
    args=[]
  }
}

function rgb(space,values){
  const [a,b,c,k]=values.map(Number)
  if(space==='g' && values.length===1)return [a,a,a]
  if(space==='rg' && values.length===3)return [a,b,c]
  if(space==='k' && values.length===4)return [a,b,c].map(x=>(1-x)*(1-k))
}

// Color settings can precede BT and remain active after ET. Temporarily
// override them only around text-showing operators, including their operands.
// Restoring the color directly keeps text positioning and spacing intact.
function editText(text,resources,rule,inherited){
  const black={space:'g',values:['0']}
  let state=inherited||{fill:black,stroke:black,mode:0}
  const stack=[], used=new Map()
  let output='',last=0,previousEnd=0,inText=false
  for(const {op,args,end} of instructions(text)){
    const start=previousEnd
    previousEnd=end
    if(op==='q')stack.push(state)
    if(op==='Q')state=stack.pop()||state
    if(op==='BT')inText=true
    if(op==='ET')inText=false
    if(op==='Tr')state={...state,mode:Number(args[0])}
    if(op==='Do'){
      const name=args[0]
      if(!used.has(name))used.set(name,state)
      else if(JSON.stringify(used.get(name))!==JSON.stringify(state)){
        // A shared form can inherit different colors at each invocation.
        // Only edit colors that are set inside the form in this case.
        used.set(name,{fill:null,stroke:null,mode:0})
      }
    }
    const code=op.toLowerCase()
    if(['g','rg','k','cs','sc','scn'].includes(code)){
      const side=op===code?'fill':'stroke'
      let space=code,values=args
      if(code==='cs'){
        space=spaces.get(args[0])||spaces.get(String(get(get(resources,'ColorSpace'),args[0].slice(1))))
        values=space==='k'?['0','0','0','1']:space==='rg'?['0','0','0']:['0']
      }else if(code==='sc'||code==='scn')space=state[side]?.space
      state={...state,[side]:{space,values}}
    }
    if(!inText||!['Tj','TJ',"'",'"'].includes(op))continue
    const before=[],after=[]
    for(const stroke of [false,true]){
      if(!(stroke?[1,2,5,6]:[0,2,4,6]).includes(state.mode))continue
      const current=state[stroke?'stroke':'fill']
      if(!current?.space)continue
      const {space,values}=current
      const color=rgb(space,values)
      if(!color||!rule.matches(...color.map(v=>Math.round(255*v))))continue
      before.push(rule.paint(stroke))
      after.push(values.join(' ')+' '+(stroke?space.toUpperCase():space))
    }
    if(before.length){
      output+=text.slice(last,start)+'\n'+before.join(' ')+'\n'+text.slice(start,end)+'\n'+after.join(' ')+'\n'
      last=end
    }
  }
  return {text:output+text.slice(last),used:used.keys(),states:used}
}

function editCommands(text,resources,rule,root){
  let state={fill:'g',stroke:'g',implicitFill:root,implicitStroke:root,mode:0}
  const stack=[], used=new Set()
  let out='', last=0, defaultFill=false, defaultStroke=false, replaced=false
  for(const {op,args,start,end} of instructions(text)){
    if(op==='q') stack.push({...state})
    if(op==='Q') state=stack.pop()||state
    if(op==='Tr') state.mode=Number(args[0])
    if(op==='Do') used.add(args[0])
    const show=['Tj','TJ',"'",'"'].includes(op)
    const form=op==='Do' && String(get(get(get(resources,'XObject'),args[0]?.slice(1))?.dict,'Subtype'))==='/Form'
    if(state.implicitFill && (form || /^(f\*?|F|[Bb]\*?)$/.test(op) || (show && [0,2,4,6].includes(state.mode))))defaultFill=true
    if(state.implicitStroke && (form || /^[SsBb]\*?$/.test(op) || (show && [1,2,5,6].includes(state.mode))))defaultStroke=true
    const code=op.toLowerCase()
    if(!['g','rg','k','cs','sc','scn'].includes(code))continue
    const stroke=op!==code, side=stroke?'stroke':'fill'
    state[stroke?'implicitStroke':'implicitFill']=false
    if(code==='cs'){
      const name=args[0]
      state[side]=spaces.get(name)||spaces.get(String(get(get(resources,'ColorSpace'),name.slice(1))))
    }else if(code!=='sc' && code!=='scn') state[side]=code
    const space=state[side]
    if(!space)continue
    const generic=code==='sc'||code==='scn'
    const values=code==='cs'?(space==='k'?['0','0','0','1']:space==='g'?['0']:['0','0','0']):args
    const color=rgb(space,values)
    if(!color)continue
    // SC/sc operands depend on the previous color space. Make that space
    // explicit so earlier RGB substitutions cannot change their meaning.
    if(generic){
      out+=text.slice(last,start)+(stroke?space.toUpperCase():space)
      last=end
    }
    if(rule.matches(...color.map(v=>Math.round(255*v)))){
      replaced=true
      out+=text.slice(last,end)+' '+rule.paint(stroke)
      last=end
    }
  }
  let prefix=''
  if(rule.matches(0,0,0)){
    if(defaultFill)prefix+=rule.paint(false)+'\n'
    if(defaultStroke)prefix+=rule.paint(true)+'\n'
  }
  return {text:prefix||replaced?prefix+out+text.slice(last):text,used}
}

function newStream(context,bytes,old){
  const stream=context.flateStream(bytes)
  if(old)for(const [k,v] of old.dict.entries()){
    if(!['/Length','/Filter','/DecodeParms','/DL'].includes(String(k)))stream.dict.set(k,v)
  }
  return stream
}

async function editImage(context,image,rule){
  const dict=image.dict
  const w=Number(get(dict,'Width')),h=Number(get(dict,'Height'))
  const space=String(get(dict,'ColorSpace'))
  if(!['/DeviceRGB','/DeviceGray'].includes(space) || Number(get(dict,'BitsPerComponent'))!==8 ||
     get(dict,'Decode') || get(dict,'Mask') || get(dict,'DecodeParms') || w*h>24000000)return
  let pixels, stride=space==='/DeviceGray'?1:3
  if(String(get(dict,'Filter'))==='/DCTDecode'){
    const bitmap=await createImageBitmap(new Blob([image.contents],{type:'image/jpeg'}),{imageOrientation:'none'})
    try{
      if(bitmap.width!==w||bitmap.height!==h)return
      const ctx=new OffscreenCanvas(w,h).getContext('2d')
      ctx.drawImage(bitmap,0,0)
      pixels=ctx.getImageData(0,0,w,h).data
      stride=4
    }finally{bitmap.close()}
  }else pixels=decode(image)
  if(pixels.length!==w*h*stride)return
  const output=new Uint8Array(w*h*3)
  let changed=false
  for(let i=0,j=0;i<pixels.length;i+=stride,j+=3){
    const r=pixels[i], g=stride===1?r:pixels[i+1], b=stride===1?r:pixels[i+2]
    if(rule.matches(r,g,b)){
      output.set(rule.to,j)
      changed=true
    }else{output[j]=r;output[j+1]=g;output[j+2]=b}
  }
  if(!changed)return
  const stream=newStream(context,output,image)
  stream.dict.set(key('ColorSpace'),key('DeviceRGB'))
  return stream
}

// Clone only changed resource paths. A form, image or resource dictionary
// may be shared by selected and unselected pages.
async function edit(context,streams,resources,rule,page,depth=0,inherited){
  const before=streams.map(s=>binary(decode(s))).join('\n')
  const result=rule.textOnly?editText(before,resources,rule,inherited):editCommands(before,resources,rule,!!page)
  if(page && !rule.textOnly && rule.matches(255,255,255)){
    const {x,y,width,height}=page.getMediaBox()
    result.text='q '+rule.paint(false)+' '+[x,y,width,height].join(' ')+' re f Q\n'+result.text
  }
  let updated
  const objects=get(resources,'XObject')
  if(objects instanceof PDFDict && depth<16){
    for(const name of result.used){
      if(!name?.startsWith('/'))continue
      const id=key(name.slice(1)),obj=objects.lookup(id)
      if(!(obj instanceof PDFRawStream))continue
      const type=String(get(obj.dict,'Subtype'))
      if(rule.textOnly && type!=='/Form')continue
      const state=result.states?.get(name)
      const cacheKey=JSON.stringify(state)
      if(!rule.cache.has(obj))rule.cache.set(obj,new Map())
      const cache=rule.cache.get(obj)
      let ref=cache.get(cacheKey)
      if(ref===undefined){
        cache.set(cacheKey,null)
        try{
          let replacement
          if(type==='/Image') replacement=await editImage(context,obj,rule)
          if(type==='/Form'){
            const inner=await edit(context,[obj],get(obj.dict,'Resources')||resources,rule,null,depth+1,state)
            if(inner.stream || inner.resources){
              replacement=inner.stream||obj.clone()
              if(inner.resources)replacement.dict.set(key('Resources'),inner.resources)
            }
          }
          if(replacement)ref=context.register(replacement)
          cache.set(cacheKey,ref||null)
        }catch{rule.skipped=true}
      }
      if(ref){
        updated??=objects.clone()
        updated.set(id,ref)
      }
    }
  }
  const changes={}
  if(updated){
    changes.resources=resources.clone()
    changes.resources.set(key('XObject'),updated)
  }
  if(result.text!==before){
    changes.stream=newStream(context,Uint8Array.from(result.text,c=>c.charCodeAt(0)),page?null:streams[0])
  }
  return changes
}

export function createEditor(from,to,tolerance,{textOnly=false}={}){
  const limit=3*(255*tolerance/100)**2
  const components=to.map(v=>Number((v/255).toFixed(7))).join(' ')
  const rule={
    to,textOnly,cache:new WeakMap(),skipped:false,
    matches:(r,g,b)=>(r!==to[0]||g!==to[1]||b!==to[2]) &&
      (r-from[0])**2+(g-from[1])**2+(b-from[2])**2<=limit,
    paint:stroke=>components+(stroke?' RG':' rg')
  }
  return {
    get skipped(){return rule.skipped},
    async apply(page){
      const context=page.doc.context
      const contents=page.node.Contents()
      const streams=contents instanceof PDFArray?contents.asArray().map(s=>context.lookup(s)):contents?[contents]:[]
      let changes
      try{
        changes=await edit(context,streams,page.node.Resources(),rule,page)
      }catch{rule.skipped=true;return false}
      if(changes.stream)page.node.set(key('Contents'),context.register(changes.stream))
      if(changes.resources)page.node.set(key('Resources'),changes.resources)
      return !!(changes.stream||changes.resources)
    }
  }
}
