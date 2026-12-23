import { ogImage, pageHtml, fontBase64 } from 'virtual:tradegrid-built-assets'
import { handleApi } from './api.js'

const decode=value=>Uint8Array.from(atob(value),character=>character.charCodeAt(0))
let fontBytes
export default {
  async fetch(request,env) {
    const path=new URL(request.url).pathname
    if(path.startsWith('/api/')) {
      if(path==='/api/documents'||path.includes('/pdf/'))fontBytes??=decode(fontBase64)
      return handleApi(request,{env,fontBytes})
    }
    if(path==='/og.png'&&ogImage)return new Response(decode(ogImage),{headers:{'content-type':'image/png','cache-control':'public, max-age=86400'}})
    if(path.includes('.'))return new Response('Not found',{status:404})
    return new Response(pageHtml,{headers:{'content-type':'text/html; charset=utf-8','x-content-type-options':'nosniff','referrer-policy':'strict-origin-when-cross-origin'}})
  },
}
