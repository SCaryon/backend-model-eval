import {Lab} from './lab.mjs'
import {strict as assert} from 'node:assert'
import {mkdtempSync} from 'node:fs'
const lab=new Lab('local-delivery-kit:s1',mkdtempSync('.local/preflight-'))
try{
 await lab.start()
 const resp=await lab.create('preflight')
 assert.equal(resp.status,404)
 for(let i=0;i<2;i++)assert.equal(lab.record('debit','k','o',60),'')
 assert.equal(lab.effects('debit').length,1)
 assert.equal(lab.record('debit','k','o',61),'key-conflict')
 assert.equal(lab.record('notify','n','o','M01'),'')
 assert.equal(lab.effects('notify').length,1)
 console.log('preflight OK',resp.status,lab.effects())
}finally{await lab.close()}
