// Local verification of the exact bundled Worker, not the Vite development app.
import {createServer} from 'node:http'
import worker from '../dist/server/index.js'
const port=Number(process.env.WORKER_PREVIEW_PORT)||3002
createServer(async(req,res)=>{
  try {
    const request=new Request(new URL(req.url,`http://127.0.0.1:${port}`),{method:req.method,headers:req.headers,...(!['GET','HEAD'].includes(req.method)?{body:req,duplex:'half'}:{})})
    const response=await worker.fetch(request,{})
    res.writeHead(response.status,Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  }catch{res.writeHead(500);res.end('Preview request failed')}
}).listen(port,'127.0.0.1',()=>console.log(`TradeGrid Worker preview: http://127.0.0.1:${port}`))
