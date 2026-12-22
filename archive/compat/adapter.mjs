// Bound only for the two pinned stage-one modules. The original scenario bodies run unmodified.
export {plan} from './catalog.mjs'
export const registry=new Map()
export async function pair(id,fn) {
 if(registry.has(id))throw Error('duplicate scenario '+id)
 registry.set(id,fn)
}
