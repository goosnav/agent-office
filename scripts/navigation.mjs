// Real production renderer diagnostic. Measures submitted frames, not display presentation.
// Usage after building: node scripts/navigation.mjs [seconds per view] [Office|Floor|Both]
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const seconds=Number(process.argv[2]??15)
const view=process.argv[3]??'Both'
assert(Number.isInteger(seconds)&&seconds>=3&&seconds<=600)
assert(['Both','Office','Floor'].includes(view))
const home=mkdtempSync(join(tmpdir(),'ao-navigation-'))
const runner=spawn(process.execPath,['build/runner.cjs'],{env:{AO_HOME:home,AO_PORT:'43995'},stdio:['ignore','pipe','inherit']})
const closed=once(runner,'exit')
let browser
try{
 const url=new URL(String((await once(runner.stdout,'data'))[0]).trim().split(' ').at(-1))
 assert.equal(url.origin,'http://127.0.0.1:43995')
 let session=''
 const call=async(path,body={})=>{
   const r=await fetch(url.origin+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:url.origin,Authorization:'Bearer '+session},body:JSON.stringify(body)})
   const result=await r.json()
   assert(r.ok,result.error)
   return result
 }
 session=(await call('session',{ticket:new URLSearchParams(url.hash.slice(1)).get('ticket')})).session
 const company=randomUUID()
 const send=(expected,command)=>call('command',{company,expected,request:randomUUID(),command})
 await send(0,{type:'create',name:'Navigation trial',owner:'Ari',positions:64,zone:'UTC'})
 const people=Array.from({length:63},(_,i)=>({
   name:'Staff '+(i+1),roles:[i<14?'Manager':i<62?'Analyst':'Reception'],
   personality:'Cautious',charter:'Review numbers',model:'Local rules',
   color:'#'+((0x406080+i*0x167391)%0xe5bead).toString(16).padStart(6,'0')
 }))
 const {snapshot}=await send(1,{type:'hire',people})
 assert.equal(snapshot.employees.length,64)
 assert.deepEqual(snapshot.turns,[])
 browser=await chromium.launch()
 const viewport={width:1920,height:1080}
 const page=await browser.newPage({viewport})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort())
 await page.addInitScript(session=>{
   sessionStorage.setItem('office-session',session)
   window.framesSubmitted=[]
   const proto=WebGL2RenderingContext.prototype
   const original=proto.clear
   proto.clear=function(...args){
     if(this.canvas.closest?.('.ao-spatial'))window.framesSubmitted.push(performance.now())
     return original.apply(this,args)
   }
 },session)
 await page.goto(url.origin)
 const click=name=>page.getByRole('button',{name,exact:true}).first().click()
 await page.locator('[data-seat=C48]').waitFor()
 console.log('Navigation',browser.version(),viewport,seconds,'seconds each, full office')
 async function stats(label,target,start) {
   const buckets=await page.evaluate(({start,seconds})=>{
     const list=Array(seconds).fill(0)
     for(const when of window.framesSubmitted){
       const i=Math.floor((when-start)/1000)
       if(i>=0&&i<seconds)list[i]++
     }
     return list
   },{start,seconds})
   const sorted=buckets.slice().sort((a,b)=>a-b)
   const fraction=buckets.filter(n=>n>=target).length/buckets.length
   console.log(label,JSON.stringify({mean:buckets.reduce((a,b)=>a+b,0)/seconds,p05:sorted[Math.floor(seconds*.05)],median:sorted[Math.floor(seconds*.5)],target,fraction,met:fraction>=.95,buckets}))
   assert(buckets.some(n=>n>0))
 }
 if(view!=='Floor'){
   await click('Office')
   const canvas=page.locator('.ao-spatial canvas')
   await canvas.waitFor()
   await page.getByText('Opening office…').waitFor({state:'hidden'})
   console.log('Renderer',await canvas.evaluate(el=>{
     const gl=el.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info')
     return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unavailable'
   }))
   await page.waitForTimeout(900)
   const before=await page.evaluate(()=>window.framesSubmitted.length)
   await page.waitForTimeout(1000)
   assert.equal(await page.evaluate(()=>window.framesSubmitted.length),before,'Rendering while idle')
   const start=await page.evaluate(seconds=>{
     const destinations=['Conference S','O01','Library','Conference W','Server Rack','Conference E','File Room','O05','Outbox','Conference N']

     let i=0
     function walk(){
       if(!document.querySelector('.officeMenu')) {
         document.querySelector('[aria-label="Office commands"]').click()
         return
       }
       const select=document.querySelector('select[aria-label="Walk to"]')
       if(!select||document.querySelector('.ao-spatial[data-walking=true]'))return
       select.value=destinations[i++%destinations.length]
       if(!select.value)throw Error('Missing navigation destination')
       select.dispatchEvent(new Event('change',{bubbles:true}))
     }
     walk()
     const timer=setInterval(()=>{if(!document.querySelector('.ao-spatial[data-walking=true]'))walk()},100)
     setTimeout(()=>clearInterval(timer),seconds*1000)
     return performance.now()
   },seconds)
   await page.waitForTimeout(seconds*1000+100)
   await stats('Office',30,start)
   assert.equal(await page.getByText('Path blocked.',{exact:false}).count(),0)
   await canvas.evaluate(el=>el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
   await page.getByText('Reload room').waitFor()
   await click('Floor')
   await page.locator('[data-seat=C48]').waitFor()
 }
 if(view!=='Office'){
   const start=await page.evaluate(seconds=>{
     const plan=document.querySelector('.ao-plan')
     const svg=plan.querySelector('svg')
     window.framesSubmitted=[]
     const start=performance.now()
     let i=0,previous=svg.getAttribute('viewBox')
     function pan(t){
       const box=svg.getAttribute('viewBox')
       if(box!==previous)window.framesSubmitted.push(t)
       previous=box
       if(t-start>=seconds*1000)return
       const key=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'][Math.floor(i++/4)%4]
       plan.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}))
       requestAnimationFrame(pan)
     }
     requestAnimationFrame(pan)
     return start
   },seconds)
   await page.waitForTimeout(seconds*1000+100)
   await stats('Floor',50,start)
 }
 assert.deepEqual(errors,[])
 assert.equal((await call('snapshot?company='+company)).revision,2)
 console.log('Navigation left company state unchanged.')
}finally{
 await browser?.close()
 runner.kill()
 await closed
 rmSync(home,{recursive:true,force:true})
}
