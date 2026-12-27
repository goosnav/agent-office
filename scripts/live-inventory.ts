// Explicit opt-in live regression. Only the installed, digest-pinned local Ollama model is used.
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import type {Company,Command} from '../src/core/types'
import {file} from '../src/core/inventory'
import {analysts} from '../src/core/team'

const home=mkdtempSync(join(tmpdir(),'agent-office-live-'))
const origin='http://127.0.0.1:43992'
const id=randomUUID()
let session='',revision=0
const launch=()=>spawn(process.execPath,['build/runner.cjs'],{env:{AO_PORT:'43992',AO_HOME:home,AO_WEB:'public'},stdio:['ignore','pipe','inherit']})
let proc=launch()
async function call(path:string,payload:unknown={}){
 const response=await fetch(origin+'/api/'+path,{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+session,'Content-Type':'application/json'},body:JSON.stringify(payload)})
 const data=await response.json()
 assert(response.ok,JSON.stringify(data))
 return data
}
async function signIn(){
 const [log]=await once(proc.stdout,'data')
 const ticket=String(log).split('#ticket=')[1].trim()
 session=(await call('session',{ticket})).session
}
async function send(command:Command){
 const c:Company=(await call('command',{company:id,expected:revision,request:randomUUID(),command})).snapshot
 revision=c.revision
 return c
}
async function wait(stage:string){
 for(let i=0;i<2200;i++){
  const c:Company=await call('snapshot?company='+id)
  revision=c.revision
  const j=c.jobs.at(-1)!
  assert(j.stage!=='blocked',j.reason+' '+JSON.stringify(c.turns.at(-1)))
  if(j.stage===stage)return c
  await delay(10)
 }
 throw Error('Timed out waiting for '+stage)
}
async function kill(){
 const exit=once(proc,'exit')
 proc.kill('SIGKILL')
 await exit
}
try{
 await signIn()
 const model=(await call('models')).find((m:{model:string})=>m.model.startsWith('llama3.2:1b@'))?.model
 assert(model,'Install llama3.2:1b first.')
 await send({type:'create',positions:16,zone:'UTC',owner:'June',name:'Real model regression'})
 await send({type:'rename',name:'Depot'})
 await send({type:'background',value:true})
 await send({type:'bind',model,enabled:true})
 await send({type:'hire',people:analysts.map(p=>({...p,model}))})
 for(const incoming of [0,4]){
  const csv='sku,location,available,order_id,incoming\nFILTER-87,East,8,PO22,'+incoming+'\nFILTER-87,East,8,PO22,'+incoming
  const job=await send({type:'assign',title:'Air filters',csv,owner:'E-101',reviewer:'E-102',target:incoming===0?undefined:12})
  if(!incoming){
   await send({type:'reply',id:job.jobs.at(-1)!.id,target:12})
   const staged=await wait('review')
   assert(!staged.jobs[0].lease)
   await kill()
   proc=launch()
   await signIn()
   // No client visits the company after restart until the reviewer has had time to work.
   await delay(10000)
   const reopened:Company=await call('snapshot?company='+id)
   assert.equal(reopened.name,'Depot')
   assert.equal(file(reopened,reopened.jobs[0].report).digest,file(staged,staged.jobs[0].report).digest)
   assert(reopened.turns.length===2,'Reviewer never started while offline')
  }
  const c=await wait('complete')
  const j=c.jobs.at(-1)!
  assert.equal(j.reason,(4-incoming)+' units short. No order placed.')
  assert.equal(c.spent,0)
  assert.equal(c.turns.length,c.jobs.length*2)
  const turns=c.turns.slice(-2)
  assert.deepEqual(turns.map(t=>t.employee),['E-101','E-102'])
  assert(turns.every(t=>t.model===model&&t.input&&t.output&&t.status==='verified'&&JSON.parse(t.response!).shortfall===4-incoming))
  console.log({job:j.id,model,revision:c.revision,report:file(c,j.report).body,review:file(c,j.result).body,turns})
 }
}finally{
 if(proc.exitCode===null&&!proc.signalCode)await kill()
 rmSync(home,{recursive:true,force:true})
}
