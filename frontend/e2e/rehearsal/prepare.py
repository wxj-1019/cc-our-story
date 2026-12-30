import shutil
import sqlite3
import sys
from pathlib import Path

source = Path(sys.argv[1]).resolve()
target = Path(sys.argv[2]).resolve()
assert target.name == "data-rehearsal" and target.parent.name == ".e2e"
assert (source / "ourstory.db").is_file()
if target.exists():
    shutil.rmtree(target)
target.mkdir(parents=True)

# 在线备份 SQLite，避免复制到正在写入的 WAL 半成品。
with sqlite3.connect(source / "ourstory.db") as origin:
    with sqlite3.connect(target / "ourstory.db") as destination:
        origin.backup(destination)
for item in source.iterdir():
    if item.name == "ourstory.db":
        continue
    if item.is_dir():
        shutil.copytree(item, target / item.name)
    else:
        shutil.copy2(item, target / item.name)
print("已在隔离目录准备一致性数据副本")
