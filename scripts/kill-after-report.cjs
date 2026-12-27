// Fault injection for the isolated live regression only. Run the real COMMIT
// first, then kill this child before it can acknowledge the handoff.
const {DatabaseSync} = require('node:sqlite')
const {writeFileSync} = require('node:fs')
const {join} = require('node:path')
const exec=DatabaseSync.prototype.exec
DatabaseSync.prototype.exec=function(sql){
 const result=exec.call(this,sql)
 if(sql==='COMMIT'&&process.env.AO_TEST_KILL==='after-report'){
  const row=this.prepare('SELECT snapshot FROM state').get()
  if(!row)return result
  const snapshot=JSON.parse(row.snapshot)
  const job=snapshot.jobs[0]
  if(job?.stage==='review'&&!job.lease&&job.report){
   const report=snapshot.files.find(f=>f.id===job.report)
   writeFileSync(join(process.env.AO_HOME,'fault.json'),JSON.stringify({digest:report.digest,revision:snapshot.revision}),{flag:'wx'})
   process.kill(process.pid,'SIGKILL')
  }
 }
 return result
}
