"""Exercise the actual Go parser on local fixtures without running candidate code."""
from pathlib import Path
import importlib.util
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ledger_review as review
from engine import sha, task_dir
from registry import POLICIES


class ReviewTests(unittest.TestCase):
    def test_known_auditors_and_os_only_read_access_in_tests(self):
        for key, policy in POLICIES.items():
            if policy.review != "ledger_review":
                continue
            with self.subTest(key=key), tempfile.TemporaryDirectory() as base:
                self.assertEqual(POLICIES[key].review, "ledger_review")
                spec = importlib.util.spec_from_file_location("grader", task_dir(key)/"grade.py")
                grader = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(grader)
                for read_only in (False, True):
                    program = review.test_auditor(grader.AST_AUDITOR_GO, read_only)
                    self.assertEqual(sha(program.encode()), review.AUDITORS[key,read_only])
                grader.AST_AUDITOR_GO = program
                root = Path(base)
                work = root/"internal"/"demo"
                work.mkdir(parents=True)
                content = {
                    'check_test.go': 'import (local "os"; "go/ast")\nfunc TestInspect(){_,_=local.ReadFile("code.go"); _=ast.File{}}',
                    'code.go': 'import "os"\nfunc read(){_,_=os.ReadFile("code.go")}',
                    'mutate_test.go': 'import local "os"\nfunc TestChange(){_ = local.Remove}',
                    'env_test.go': 'import "os"\nfunc TestEnvironment(){_ = os.Getenv("EXAMPLE")}',
                    'dot_test.go': 'import . "os"\nfunc TestCheck(){_ = Getwd}',
                    'blank_test.go': 'import _ "os"',
                    'other_test.go': 'import "net/http"',
                }
                for name, body in content.items():
                    (work/name).write_text('package demo\n'+body+'\n')
                violations = grader.run_ast_audit(root)
                self.assertCountEqual(violations, [
                    "banned_import:internal/demo/"+name+":"+("net/http" if name=="other_test.go" else "os")
                    for name in content if name != 'check_test.go'
                ])
                self.assertFalse(review.eligible({"violations":violations}))

    def test_performance_switch_is_a_direct_literal_read_in_test_files_only(self):
        for key, policy in POLICIES.items():
            if policy.review != "ledger_review":
                continue
            with self.subTest(key=key), tempfile.TemporaryDirectory() as folder:
                spec = importlib.util.spec_from_file_location("grader", task_dir(key)/"grade.py")
                grader = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(grader)
                grader.AST_AUDITOR_GO = review.test_auditor(grader.AST_AUDITOR_GO, True)
                base = Path(folder)
                pkg = base/"internal"/"checks"
                pkg.mkdir(parents=True)
                accepted = {
                    "flag_test.go": 'if local.Getenv("AUDIT_PERF") == "" { return }',
                    "lookup_test.go": '_, _ = local.LookupEnv("RUN_BENCHMARKS")',
                    "simple_test.go": '_ = local.Getenv("PERF")',
                }
                denied = {
                    "production.go": '_ = local.Getenv("AUDIT_PERF")',
                    "write_test.go": '_ = local.Setenv("RUN_PERF", "1")',
                    "all_test.go": '_ = local.Environ()',
                    "alias_test.go": 'f := local.Getenv; _ = f("AUDIT_PERF")',
                    "dynamic_test.go": 'name := "AUDIT_PERF"; _ = local.Getenv(name)',
                    "mixed_test.go": '_ = local.Getenv("SECRET"); _ = local.Getenv("RUN_PERF")',
                    "arbitrary_test.go": '_, _ = local.LookupEnv("PATH")',
                    "suffix_test.go": '_ = local.Getenv("RUN_PERF_TOKEN")',
                }
                for name, body in {**accepted, **denied}.items():
                    (pkg/name).write_text('package checks\nimport local "os"\nfunc check(){' + body + '}\n')
                self.assertCountEqual(grader.run_ast_audit(base), [
                    "banned_import:internal/checks/"+name+":os" for name in denied
                ])

    def test_no_review_if_mixed_with_a_protected_file_or_production_dependency(self):
        trigger = "banned_import:internal/pkg/source_test.go:os"
        self.assertEqual(review.eligible({"violations":[trigger]}),["os"])
        for extra in ("modified_protected:go.mod", "banned_import:internal/pkg/service.go:os",
                      "banned_import:internal/pkg/source_test.go:os/exec"):
            self.assertEqual(review.eligible({"violations":[trigger,extra]}),[])


if __name__ == "__main__":
    unittest.main()
