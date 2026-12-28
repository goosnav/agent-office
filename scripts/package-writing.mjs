// Opt-in Ubuntu release test. Starts only the bundled runner and an already
// installed llama3.2:1b model. Use a trusted locally generated archive.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'

const archive = resolve(process.argv[2])
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const zipHash = digest(readFileSync(archive))
assert.equal(zipHash, readFileSync(archive+'.sha256','utf8').split(' ')[0])
const origin = 'http://127.0.0.1:43851'
const busy = async () => fetch(origin+'/api/ready', {signal:AbortSignal.timeout(2000),redirect:'error'}).then(()=>true,()=>false)
assert(!(await busy()),'Use a host with port 43851 free.')
const root = mkdtempSync(join(tmpdir(), 'Agent Office — writing & '))
const home = join(root,'home')
const executable = join(root,'Agent Office','Agent Office')
let browser, page
const faults = []
const company = 'Orchard Studio'
const brief = 'Invite the team to try our new coffee in the Willow room on Wednesday at 10 am. Ask them to bring a mug.'
const btn = name => page.getByRole('button',{name,exact:true})
const inspector = () => page.getByRole('complementary',{name:'Inspector'})

async function open(){
  // xdg-open runs the test BROWSER helper. Hand its temporary link to a
  // fresh Playwright browser. No persistent key or session goes to logs.
  execFileSync(executable, [], {
    cwd:home, timeout:30000, stdio:['ignore','pipe','pipe'],
    env:{ HOME:home, BROWSER:'office-qa-open', PATH:home+':/usr/bin:/bin'}
  })
  const url=readFileSync(join(home,'private-link'),'utf8').trim()
  assert(url.startsWith(origin+'/#ticket='))
  browser=await chromium.launch()
  page=await browser.newPage({viewport:{width:1360,height:850},acceptDownloads:true})
  page.setDefaultTimeout(12000)
  page.on('pageerror',error=>faults.push(error.message))
  await page.route('**/*',route=>{
    const target=new URL(route.request().url())
    if(target.origin===origin) return route.continue()
    faults.push('Nonlocal request '+target.origin)
    return route.abort()
  })
  await page.goto(url)
  await page.getByRole('dialog',{name:'New company'}).or(btn('New company')).waitFor()
  assert.equal(page.url(),origin+'/')
}

async function fileMenu(action){
  await btn('File').click()
  await btn(action).click()
}
async function download(label){
  const row=inspector().locator('details').filter({hasText:label}).first()
  await row.locator('summary').click()
  const [download]=await Promise.all([page.waitForEvent('download'),row.getByRole('button',{name:/Download/}).click()])
  const bytes=readFileSync(await download.path())
  assert((await row.innerText()).includes(digest(bytes)))
  return {name:download.suggestedFilename(),body:bytes.toString('utf8'),hash:digest(bytes)}
}
function processes(){
  return readdirSync('/proc').filter(s=>/^\d+$/.test(s)).map(Number).filter(pid=>{
    try{
      const path=readlinkSync('/proc/'+pid+'/exe')
      return path===executable || path.startsWith(join(home,'.config/Agent Office/node-'))
    }catch{return false}
  })
}
async function writing(){
  mkdirSync(home)
  writeFileSync(join(home,'office-qa-open'),'#!/bin/sh\numask 077\nprintf "%s" "$1" > "$HOME/private-link"\n',{mode:0o700})
  execFileSync('unzip',['-q',archive,'-d',root])
  const started=Date.now()
  await open()
  console.log('Opened',zipHash,browser.version(),'in',Date.now()-started,'ms')
  const setup=page.getByRole('dialog',{name:'New company'})
  await setup.getByLabel('Company template',{exact:true}).selectOption({label:'Writing team'})
  await setup.getByLabel('Company name').fill(company)
  await setup.getByLabel('Your name').fill('Adam')
  await btn('Next').click()
  await btn('16 positions').click()
  await btn('Next').click()
  await btn('Next').click()
  await setup.getByLabel('AI source',{exact:true}).selectOption('ollama')
  const model=setup.getByLabel('AI model',{exact:true})
  await model.selectOption({label:'llama3.2:1b'})
  assert.match(await model.inputValue(),/^llama3\.2:1b@[0-9a-f]{64}$/)
  // Keep normal onboarding on. Check the installed app can use both briefs on
  // subsequent work and can restore the same company from an encrypted backup.
  assert(await setup.getByLabel(/Develop profiles with AI/).isChecked())
  await setup.getByRole('checkbox', { name: /Start independent work/ }).uncheck()
  await btn('Create company').click()
  await page.getByText('Local runner',{exact:false}).waitFor()
  await fileMenu('Keep working after close')
  await page.getByText('Background on',{exact:true}).waitFor()
  const companyDir=join(home,'.config','Agent Office','companies','company-001')
  for(const employee of ['E-101','E-102']){
    const personDesk=join(companyDir,'desks',employee)
    const limit=Date.now()+95000
    while(!readdirSync(personDesk).includes('role.md')&&Date.now()<limit)await delay(300)
    const profile=readFileSync(join(personDesk,'role.md'),'utf8')
    for(const field of ['Role','Objective','Boundaries','Relationships'])assert(profile.includes(field+': '))
  }
  // The runner writes role.md before the next browser poll. Wait for the
  // creation, background preference and both start/finish pairs to be visible.
  await page.getByText('Synced · Rev 6',{exact:true}).waitFor()
  console.log('Verified two employee role briefs before assignment.')
  await page.getByRole('navigation').getByRole('button',{name:/Marco/}).click()
  await btn('Assign').click()
  await page.getByLabel('Task',{exact:true}).fill(brief)
  await page.getByLabel('Request a review',{exact:true}).check()
  await page.getByLabel('Reviewer',{exact:true}).selectOption('E-102')
  await btn('Assign now').click()
  await inspector().getByText(/W-1 · /).waitFor()
  await browser.close()
  console.log('Browser closed after handoff')
  await delay(20000)
  await open()
  assert.equal(await page.getByLabel('Company',{exact:true}).locator('option:checked').innerText(),company)
  await btn('Assignments').click()
  await inspector().getByText('Draft accepted by AI',{exact:true}).waitFor({timeout:150000})
  const source=await download(/brief\.txt/)
  const draft=await download(/draft-v[12]\.txt/)
  const review=await download(/review\.txt/)
  assert.equal(source.body,brief)
  for(const detail of [/Willow/i,/Wednesday/i,/10(?::00)?\s*a\.?m/i,/mug/i,/coffee/i])assert.match(draft.body,detail)
  assert.doesNotMatch(draft.body,/mug to share|share (?:your |a )?mug/i,'The brief only asks each reader to bring a mug.')
  assert.match(review.body,/Julian/)
  assert.match(review.body,/Editor decision: accept/)
  assert(review.body.includes(draft.hash)&&review.body.includes(source.hash))
  assert.match(readFileSync(join(companyDir,'.gitignore'),'utf8'),/^\*$/m)
  for (const name of ['library','tools','inbox','receipts']) assert(readdirSync(companyDir).includes(name))
  for(const [id,doc] of [['E-01',source],['E-101',draft],['E-102',review]]){
    const folder=join(companyDir,'desks',id,'files')
    assert(readdirSync(folder).some(name=>digest(readFileSync(join(folder,name)))===doc.hash),'Missing matching desk file for '+id)
  }
  console.log('Verified signed work copies in three distinct desk folders.')
  console.log({draft,review})
  await btn('Server Rack').click()
  const usage=await inspector().innerText()
  for(const id of ['E-101','E-102'])assert(usage.includes(id+' · llama3.2:1b · response received'))
  console.log(usage.split('confirmed tokens').at(-1))
  const phrase=randomBytes(12).toString('hex')
  await fileMenu('Back up company…')
  await page.locator('input[name=password]').fill(phrase)
  await page.locator('input[name=confirm]').fill(phrase)
  const [backup]=await Promise.all([page.waitForEvent('download'),btn('Save backup').click()])
  const saved=join(home,'sample.office')
  await backup.saveAs(saved)
  assert.equal(readFileSync(saved).subarray(0,8).toString(),'OFFICE01')
  await fileMenu('Open ZIP or backup…')
  await page.getByLabel('Company file').setInputFiles(saved)
  await page.locator('input[name=password]').fill(phrase)
  await btn('Open read-only').click()
  await page.getByText('Read-only backup',{exact:false}).waitFor()
  await btn('Assignments').click()
  assert.equal((await download(/draft-v[12]\.txt/)).hash,draft.hash)
  assert.equal((await download(/review\.txt/)).hash,review.hash)
  page.once('dialog',dialog=>dialog.accept())
  await fileMenu('Quit runner')
  await page.getByText(/Runner closed/).waitFor()
  assert.deepEqual(faults,[])
  await browser.close()
  for(let i=0;i<100&&processes().length;i++)await delay(100)
  assert.equal(processes().length,0)
  assert(!(await busy()))
  console.log('PASS: packaged local writing, cold browser reopen, draft and review downloads, encrypted backup reimport, quit')
}
try{
  await writing()
} catch(error){
  if(page&&!page.isClosed())console.error((await page.locator('body').innerText()).slice(-1600))
  throw error
} finally{
  await browser?.close()
  for(const pid of processes())process.kill(pid,'SIGTERM')
  rmSync(root,{recursive:true,force:true})
}
