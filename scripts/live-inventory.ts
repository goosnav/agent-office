// Explicit opt-in live regression. Only the installed, digest-pinned local Ollama model is used.
import {strict as assert} from 'node:assert'
import {once} from 'node:events'
import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as delay} from 'node:timers/promises'
import type {Company,Command} from '../src/core/types'
import {performanceReport} from '../src/core/performance'
import {budgetState} from '../src/core/budget'
import {file} from '../src/core/inventory'
import {analysts} from '../src/core/team'

const home=mkdtempSync(join(tmpdir(),'agent-office-live-'))
const origin='http://127.0.0.1:43992'
const id=randomUUID()
let session='',revision=0
const launch=(crash=false)=>spawn(process.execPath,[...(crash?['--require','./scripts/kill-after-report.cjs']:[]),'build/runner.cjs'],{env:{AO_TEST_KILL:crash?'after-report':'',AO_PORT:'43992',AO_HOME:home,AO_WEB:'public'},stdio:['ignore','pipe','inherit']})
let proc=launch(true)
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
 for(let i=0;i<1250;i++){
  const c:Company=await call('snapshot?company='+id)
  revision=c.revision
  const j=c.jobs.at(-1)!
  assert(j.stage!=='blocked',j.reason+' '+JSON.stringify(c.turns.at(-1)))
  if(j.stage===stage)return c
  await delay(150)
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
 await send({type:'create',positions:16,zone:'UTC',owner:'John',name:'Real model regression'})
 await send({type:'rename',name:'Depot'})
 await send({type:'background',value:true})
 await send({type:'bind',model,enabled:true})
 await send({type:'hire',people:analysts.map(p=>({...p,model}))})
 const {path:workspace}=await call('workspace?company='+id)
 assert.equal(workspace,join(home,'companies','company-001'))
 const desk=join(workspace,'desks','E-101')
 for(const incoming of [0,4]){
  const csv='sku,location,available,order_id,incoming\nFILTER-87,East,8,PO22,'+incoming+'\nFILTER-87,East,8,PO22,'+incoming
  const job=await send({type:'assign',title:'Air filters',csv,owner:'E-101',reviewer:'E-102'})
  if(!incoming){
   await send({type:'reply',id:job.jobs.at(-1)!.id,target:12,remember:true})
   const [,signal]=await once(proc,'exit',{signal:AbortSignal.timeout(110000)})
   assert.equal(signal,'SIGKILL')
   const staged=JSON.parse(readFileSync(join(home,'fault.json'),'utf8'))
   proc=launch()
   await signIn()
   // No client visits the company after restart until the reviewer has had time to work.
   await delay(10000)
   const reopened:Company=await call('snapshot?company='+id)
   assert.equal(reopened.name,'Depot')
   assert.equal(file(reopened,reopened.jobs[0].report).digest,staged.digest)
   assert(reopened.turns.length===2,'Reviewer never started while offline')
  }
  if(incoming){
   assert.equal(job.jobs.at(-1)?.stage, 'prepare')
   assert.equal(job.jobs.at(-1)?.targetVersion, 1)
  }
  const c=await wait('complete')
  const j=c.jobs.at(-1)!
  assert.equal(j.reason,(4-incoming)+' units short. No order placed.')
  assert.equal(c.spent,0)
  assert.equal(readFileSync(join(desk,'files',j.report+'-stock.csv'),'utf8'),file(c,j.report).body)
  assert.equal(readFileSync(join(workspace,'desks','E-102','files',j.result+'-review.txt'),'utf8'),file(c,j.result).body)
  assert.match(file(c,j.result).body,/Target v1 · 12 units · E-01 · W-1 · F-1/)
  assert(c.turns.every(t=>t.hold?.tokens===2248))
  assert.equal(c.turns.length,c.jobs.length*2)
  const turns=c.turns.slice(-2)
  assert.deepEqual(turns.map(t=>t.employee),['E-101','E-102'])
  assert(turns.every(t=>t.model===model&&t.input&&t.output&&t.status==='verified'&&JSON.parse(t.response!).shortfall===4-incoming))
  console.log({job:j.id,model,revision:c.revision,report:file(c,j.report).body,review:file(c,j.result).body,turns})
 }
 await send({type:'ask',recipient:'E-101',body:'What SKU did you check and how many units are incoming? Quote the SKU and the incoming count.'})
 async function queryAnswer(){
  for(let i=0;i<500;i++){
   const c:Company=await call('snapshot?company='+id)
   if(c.memos[0].state==='failed')throw Error(c.memos[0].failure)
   if(c.memos[1])return c
   await delay(200)
  }
  throw Error('No reply in 100 seconds')
 }
 const answered=await queryAnswer()
 assert.equal(answered.memos[1].replyTo,answered.memos[0].id)
 assert.equal(answered.turns.length,5)
 assert.equal(answered.jobs.length,2)
 assert.equal(answered.spent,0)
 console.log(answered.memos[1],answered.turns[4])
 assert.match(answered.memos[1].body,/FILTER-87/i)
 assert.match(answered.memos[1].body,/4|four/i)
 assert.equal(answered.memos[1].evidence,answered.jobs.at(-1)?.report)
 assert.equal(answered.turns[4].hold?.tokens,8704)
 assert.equal(budgetState(answered,Date.now()).pending,0)
 revision=answered.revision
 const recent=['E-101','E-102'].flatMap(employee=>performanceReport(answered,employee,Date.now()).signals.map(s=>({employee,...s})))
 console.log('Verified task check-ins',recent)
 assert(recent.length>0,'The model supplied no check-in on any of its four structured stock turns.')
 const signal=recent[0]
 const noted=await send({type:'followUp',employee:signal.employee,work:signal.work,observed:signal.at,source:signal.source,body:'Compared the incoming stock with the receiving log.'})
 assert.equal(noted.turns.length,5)
 assert.equal(noted.followUps?.length,1)
 assert(performanceReport(noted,signal.employee,Date.now()).signals.some(s=>s.reviewed))
 const copy=(await call('command',{company:randomUUID(),expected:0,request:randomUUID(),command:{type:'restore',snapshot:noted}})).snapshot
 assert(copy.reviewOnly && copy.paused)
 assert.deepEqual(copy.turns,noted.turns)
 assert.deepEqual(copy.followUps,noted.followUps)
 const fields={owner:'E-101',reviewer:'E-102',title:'Missing count',target:12}
 await send({type:'assign',...fields,csv:'sku,location,available,order_id,incoming\nFILTER-87,East,,PO22,4'})
 for(let i=0;i<100;i++){
  const c:Company=await call('snapshot?company='+id)
  if(c.jobs[2].stage==='blocked'){
   assert.match(c.jobs[2].reason,/available count/)
   assert.equal(c.turns.length,5)
   revision=c.revision
   console.log('Blocked missing input without model spend', c.jobs[2].reason)
   break
  }
  assert(i<99,'Missing count did not block')
  await delay(150)
 }
 // The only source of this fresh label is a manual edit to one employee's desk.
 const label='ORCHID-'+String(1000+Math.floor(Math.random()*9000))
 writeFileSync(join(desk,'context.md'),'My receiving zone is '+label+'.')
 writeFileSync(join(workspace,'desks','E-102','context.md'),'My receiving zone is ROSE-903.')
 await send({type:'ask',recipient:'E-101',body:'What is your receiving zone in your context.md notes? Give the exact zone label.'})
 for(let i=0;i<500;i++){
  const c:Company=await call('snapshot?company='+id)
  assert.notEqual(c.memos[2].state,'failed',c.memos[2].failure)
  if(c.memos[3]){
    const reply=c.memos[3]
    console.log('Edited desk context',label,reply.body,c.turns[5].contextDigest)
    assert(reply.body.includes(label)&&!reply.body.includes('ROSE-903'))
    assert.doesNotMatch(reply.body,/not aware|unable|couldn.t|don.t know|unknown|cannot|not specified|no information/i)
    assert.equal(c.turns.length,6)
    assert(c.turns[5].contextDigest && !c.turns[4].contextDigest)
    assert(readFileSync(join(desk,'messages',reply.id+'.txt'),'utf8').includes(reply.body))
    assert.equal(budgetState(c,Date.now()).pending,0)
    break
  }
  assert(i<499,'No response to the workspace question')
  await delay(200)
 }
}finally{
 if(proc.exitCode===null&&!proc.signalCode)await kill()
 rmSync(home,{recursive:true,force:true})
}
