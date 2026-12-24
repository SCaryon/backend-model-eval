"""Rebuild the reviewed ZIP from a pinned upstream source archive, without any client."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import sys
import tarfile
import tempfile
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
sys.path.insert(0,str(ROOT/'experiments/review'))
import handout
from engine import read,sha
from intake import archive_files

REV='dee298cebdb043ac3398c7e025ff7805715684c8'
ARCHIVE='b2033d9e94241300a19047b29ae00da6afb9692e422da92b71d8ae09a3a5faf5'
SPEC=read(HERE/'candidate.json')


def source(root,archive):
    if sha(archive.read_bytes())!=ARCHIVE:
        raise ValueError('上游压缩包不匹配')
    with tarfile.open(archive) as t:
        for member in t:
            name=member.name.removeprefix('mattermost-'+REV+'/')
            if not (name.startswith('server/') or name in ('NOTICE.txt','LICENSE.txt')):
                continue
            if member.isdir() or Path(name).name=='AGENTS.md':
                continue
            if not member.isfile() or '..' in Path(name).parts:
                raise ValueError('非预期仓库文件')
            path=root/name
            path.parent.mkdir(exist_ok=True,parents=True)
            with path.open('xb') as f:
                shutil.copyfileobj(t.extractfile(member),f)
            path.chmod(0o755 if member.mode & 0o111 else 0o644)
    shutil.copyfile(root/'server/enterprise/LICENSE',root/'LICENSE.enterprise')
    for name in ('go.work','go.work.sum'):
        shutil.copyfile(HERE/'workspace'/name,root/'server'/name)
    if handout.baseline(root,HERE/'TASK.md')!=SPEC['handout']:
        raise ValueError('独立源码基线或工单已经变动')


def recreate(archive,target):
    # ZIP metadata is frozen separately. Do not normalize upstream source text.
    with tempfile.TemporaryDirectory() as temp:
        root=Path(temp)
        source(root,archive)
        shutil.copyfile(HERE/'TASK.md',root/'TASK.md')
        records=read(HERE/'workspace/zip-layout.json')
        with zipfile.ZipFile(target,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=5) as z:
            for file in sorted(root.rglob('*')):
                if not file.is_file():continue
                name=file.relative_to(root).as_posix()
                if name in records['start']:
                    stamp=tuple(records['start'][name])
                info=zipfile.ZipInfo(name,stamp)
                mode=0o600 if name in records['private'] else file.stat().st_mode&0o777
                info.external_attr=(0o100000|mode)<<16
                z.writestr(info,file.read_bytes(),compress_type=zipfile.ZIP_DEFLATED,compresslevel=5)
        handout.verify(archive_files(target,SPEC['starterSha256']),SPEC['handout'],'')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source',type=Path,default=ROOT/'.local/unread-pilot/source.tgz')
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    dest=args.out or ROOT/'.local/bench-candidates'/HERE.name/SPEC['starterSha256']/'starter.zip'
    dest.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=dest.parent) as temp:
            work=Path(temp)/'starter.zip'
            recreate(args.source,work)
            work.replace(dest)
    handout.verify(archive_files(dest,SPEC['starterSha256']),SPEC['handout'],'')
    print('整包核对通过',dest)


if __name__=='__main__':
    main()
