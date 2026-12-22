import {txt} from '../common.mjs'
// Use the previous public API observer for all 823 historical points.
export function source(t){
 const shared=txt('workshop/business/drive.go.txt')
 if(t==='perf')return shared.replace('"atelier/desk"','"atelier/desk"\n "atelier/desk/internal/loadtest"')
  .replace('type request struct {','type request struct {\n Load *Load')
  .replace('type step struct {','type Load struct{ Seed,Size int }\ntype step struct {\n Seed int')
  .replace('case "new":','case "measure":return loadtest.Measure(s.Seed,800),nil\n case "new":')
  .replace('if (len(os.Args) > 1)',`if in.Load!=nil{
   if err:=json.NewEncoder(os.Stdout).Encode(loadtest.Measure(in.Load.Seed,in.Load.Size));err!=nil{panic(err)}
   return
  }
  if (len(os.Args) > 1)`)
 if(t!=='stream')throw Error('bad task')
 return shared.replace('"errors"','"errors"\n "io"\n "strconv"')
  .replace('type step struct {','type step struct {\n Stream *Sample')
  .replace('case "new":','case "decode":return stream(s.Stream),nil\n case "new":')+'\n'+txt('v18/business/scan.go.txt')
}
