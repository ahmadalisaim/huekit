self.onmessage=async({data:{base,rgba}})=>{try{
 const progress=(message)=>self.postMessage({message});progress('Loading the local cutout engine…');
 const ort=await import(/* @vite-ignore */base+'ort.wasm.min.mjs');ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;ort.env.wasm.wasmPaths=base;
 const session=await ort.InferenceSession.create(base+'u2netp.onnx',{executionProviders:['wasm'],graphOptimizationLevel:'all'});progress('Finding the main subject…');
 const n=320*320,input=new Float32Array(n*3),mean=[.485,.456,.406],std=[.229,.224,.225];let max=1;
 for(let i=0;i<rgba.length;i+=4)max=Math.max(max,rgba[i],rgba[i+1],rgba[i+2]);
 for(let i=0;i<n;i++)for(let c=0;c<3;c++)input[c*n+i]=(rgba[4*i+c]/max-mean[c])/std[c];
 const name=session.outputNames[0],outputs=await session.run({[session.inputNames[0]]:new ort.Tensor('float32',input,[1,3,320,320])},[name]);const raw=outputs[name].data;let min=Infinity,hi=-Infinity;for(const x of raw){min=Math.min(min,x);hi=Math.max(hi,x)}
 if(!(hi-min>.01))throw Error('No distinct subject found. Try a photo with clearer separation.');const mask=new Uint8ClampedArray(n);for(let i=0;i<n;i++)mask[i]=255*(raw[i]-min)/(hi-min);self.postMessage({mask},[mask.buffer]);
 }catch(e){self.postMessage({error:e.message||String(e)})}};