import {Script} from './tape.mjs'
import {migrate} from './migrate.mjs'
import {restore} from './restore.mjs'
import {receipt} from './receipt.mjs'
import {groups} from './catalog.mjs'
import {grade} from './grade.mjs'
import {self} from '../../lab/business/tests.mjs'
import {transfer} from './transfer.mjs'
export function plan(task,n,race=false){
 const t=new Script(task,n)
 ;({migrate,restore,receipt})[task](t)
 return t.build(race)
}
export const suite=t=>({groups:groups(t),grade,plan:(n,race)=>plan(t,n,race),self,transfer:(...args)=>transfer(t,...args)})
