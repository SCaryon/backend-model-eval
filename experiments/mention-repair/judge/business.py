"""Only the business assertions and their isolated PostgreSQL/Mattermost fixtures."""
from checks import GROUPS, Worker, exercise, provision
from lab import Lab
from live import verify_live


def test(program,groups):
    result={}
    for name in groups:
        # A broken worker, an outstanding lock or a changed schema must not leak to the next group.
        with Lab(real=False) as db:
            provision(db)
            worker=Worker(db,program)
            try:
                exercise(worker,name)
            except AssertionError as err:
                result[name]={"ok":False,"evidence":str(err)}
            else:
                result[name]={"ok":True}
                if hasattr(worker,"cost"):
                    result[name]["cost"]=worker.cost
    return result


def integrated(program):
    evidence={}
    try:
        verify_live(program,evidence)
        return {"ok":True,"http":evidence}
    except AssertionError as err:
        if "reproduce " in str(err):
            raise
        return {"ok":False,"evidence":str(err),"http":evidence}


def verify(program):
    return {**test(program, GROUPS), "live":integrated(program)}
