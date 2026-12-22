"""A health-only service fails SKU setup. Verify the partial report survives."""
import tempfile
import zipfile
from pathlib import Path
from build import starter, build
from run import trial, here, work

if __name__ == '__main__':
    work.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(dir=work) as temp, zipfile.ZipFile(starter) as z:
        z.extractall(temp)
        src = Path(temp)/'cmd/server'
        src.mkdir(parents=True)
        (src/'main.go').write_text('''package main
import "net/http"
func main() {
    http.HandleFunc("/healthz", func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) })
    panic(http.ListenAndServe(":8080", nil))
}
''')
        binary = build(Path(temp))
        result = trial('candidate', 'basic', binary)
        assert result['checks'] == {'L1.boot': True, 'phaseComplete': False, 'L0.logs': True}
        assert result['interrupted'] == {'exitCode': 1, 'requiresReview': True}
        (here/'interruption.json').write_bytes((binary.parent/'candidate-basic.json').read_bytes())
