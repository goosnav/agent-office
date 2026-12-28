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
 const people=Array.from({length:64},(_,i)=>({
   name:'Staff '+(i+1),roles:[i<15?'Manager':i<63?'Analyst':'Reception'],
   personality:'Cautious',charter:'Review numbers',model:'Local rules',
   color:'#'+((0x406080+i*0x167391)%0xe5bead).toString(16).padStart(6,'0')
 }))
 const {snapshot}=await send(1,{type:'hire',people})
 assert.equal(snapshot.employees.length,65)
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
 assert.match(await page.locator('[data-seat=O01]').getAttribute('aria-label'), /Staff 1 · Manager/)
 assert.equal(await page.locator('[data-seated]').count(),64)
 assert.equal(await page.locator('[data-seated="E-01"], [data-walking="E-01"]').count(),0)
 assert.equal(await page.locator('[aria-label="Ari portrait"]').count(),0)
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
   // A first visit as owner starts at the entrance, even with O01 occupied.
   const camera='ao/walk/'+company+'/64'
   await click('3D office')
   await page.locator('.ao-spatial canvas').waitFor()
   await page.locator('.ao-loading').waitFor({state:'hidden'})
   await click('2D office')
   await page.locator('[data-seat=C48]').waitFor()
   const spawn=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),camera)
   assert.deepEqual([spawn.x,spawn.z,spawn.yaw],[0,19.35,0])
   // Start the timing sample clear of obstacles in the central aisle.
   const initial={x:-1.6,z:10,yaw:0,pitch:-0.14}
   await page.evaluate(({camera,initial})=>localStorage.setItem(camera,JSON.stringify(initial)),{camera,initial})
   await click('3D office')
   const canvas=page.locator('.ao-spatial canvas')
   await canvas.waitFor()
   await page.locator('.ao-loading').waitFor({state:'hidden'})
   console.log('Renderer',await canvas.evaluate(el=>{
     const gl=el.getContext('webgl2'), ext=gl.getExtension('WEBGL_debug_renderer_info')
     return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'unavailable'
   }))
   await page.waitForTimeout(900)
   const before=await page.evaluate(()=>window.framesSubmitted.length)
   await page.waitForTimeout(1000)
   assert.equal(await page.evaluate(()=>window.framesSubmitted.length),before,'Rendering while idle')
   // Walk straight, then circle through the aisle. Keep moving for long samples
   // instead of holding forward against a wall and counting stationary frames.
   await canvas.focus()
   const start=await page.evaluate(()=>performance.now())
   await page.keyboard.down('w')
   await page.waitForTimeout(2500)
   await page.keyboard.down('r')
   await page.waitForTimeout(seconds*1000-2500)
   await page.keyboard.up('r')
   await page.keyboard.up('w')
   await stats('Office',30,start)
   assert.equal(await page.getByText('Path blocked.',{exact:false}).count(),0)
   await canvas.evaluate(el=>el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
   await page.getByText('Reload room').waitFor()
   await click('2D office')
   await page.locator('[data-seat=C48]').waitFor()
   const pose=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),camera)
   assert(pose.z<initial.z-0.1,'Walking did not advance down the aisle')
   assert(pose.yaw<initial.yaw-0.05,'Turning while walking had no effect')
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
