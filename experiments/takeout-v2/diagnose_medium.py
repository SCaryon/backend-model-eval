"""Supplementary replay in an isolated copy. Never overwrite the first grade."""
from pathlib import Path
from run import here,work
import tempfile,shutil,subprocess,sys,json
def replay(model,phase,count):
    job=work/'medium/jobs'/model
    dst=job/'diagnostic'
    dst.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=work) as tmp:
        t=Path(tmp)
        shutil.copy(here/'run.py',t/'run.py')
        shutil.copy(Path((job/'binary').read_text()),t/'server')
        driver=(here/'driver.py').read_text()
        if phase=='basic':
            driver=driver.replace(" check('L1.idempotency',"," metrics['responses']=[[n,a.get('id'),a.get('code')] for n,a in results]\n check('L1.idempotency',")
        (t/'driver.py').write_text(driver)
        for i in range(count):
            path=dst/(phase+str(i)+'.json')
            if path.exists():continue
            subprocess.run([sys.executable,'-B',str(t/'run.py'),'candidate:'+phase+':'+str(t/'server')],check=True)
            shutil.copy(t/('candidate-'+phase+'.json'),path)
if __name__=='__main__':
    replay(sys.argv[1],sys.argv[2],int(sys.argv[3]))
