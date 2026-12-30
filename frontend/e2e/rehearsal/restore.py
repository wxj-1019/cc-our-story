import shutil
import sys
import zipfile
from pathlib import Path

archive = Path(sys.argv[1]).resolve()
target = Path(sys.argv[2]).resolve()
assert target.name == "data-rehearsal" and target.parent.name == ".e2e"
assert archive.is_file()

old = target.with_name("data-rehearsal-before-restore")
if old.exists():
    shutil.rmtree(old)
target.rename(old)
target.mkdir()
with zipfile.ZipFile(archive) as zipped:
    for member in zipped.namelist():
        relative = Path(member)
        assert not relative.is_absolute() and ".." not in relative.parts
    zipped.extractall(target)
assert (target / "ourstory.db").is_file()
assert (target / "ourstory.json").is_file()
print("已把完整备份解压到新目录，旧数据目录改名保留")
