import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join,resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {write,hash,read,raceBase} from './lib.mjs'
import {runBox,checkRun} from './judge/box.mjs'

export const location='runs/repair-140/controls/race.json.gz'
export function calibrateDetector(){
 assert(!fs.existsSync(location))
 const dir=fs.mkdtempSync(resolve('.local/repair-platform-'))
 fs.mkdirSync(join(dir,'cmd/probe'),{recursive:true})
 fs.copyFileSync('repair/judge/Race.Dockerfile',join(dir,'Dockerfile'))
 fs.copyFileSync('repair/control/canary.go.txt',join(dir,'cmd/probe/main.go'))
 fs.writeFileSync(join(dir,'go.mod'),'module atelier/detector\n\ngo 1.24.0\n')
 const image=execFileSync('docker',['build','--network=none','--pull=false','--quiet',dir],{encoding:'utf8',timeout:300000}).trim().split('\n').at(-1)
 const boxes=[true,false].map(Guard=>runBox(image,'race',{Guard}))
 const datum={image,boxes,base:raceBase,source:hash('repair/control/canary.go.txt'),recipe:hash('repair/judge/Race.Dockerfile')}
 validateDetector(datum)
 write(location,datum)
}
export function validateDetector(d=read(location)){
 assert.equal(d.base,raceBase)
 assert.equal(d.source,hash('repair/control/canary.go.txt'))
 assert.equal(d.recipe,hash('repair/judge/Race.Dockerfile'))
 const [yes,no]=d.boxes
 assert.equal(d.boxes.length,2)
 assert(checkRun(yes,d.image,'race',{Guard:true}))
 assert.equal(yes.stdout.trim(),'2')
 assert(!yes.stderr)
 assert(!checkRun(no,d.image,'race',{Guard:false}))
 assert.equal(no.exit,66)
 assert.match(no.stderr,/WARNING: DATA RACE/)
 assert(!no.error&&!no.oom)
 assert.notEqual(yes.box.id,no.box.id)
 return d.boxes
}
