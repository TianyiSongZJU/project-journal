"""Point the installed plugin at one Journal profile, without copying any secrets."""
import argparse
import os
from pathlib import Path
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("session", help="Absolute path displayed in Project Journal settings")
    args = parser.parse_args()
    session = Path(args.session).expanduser()
    if (not session.is_absolute() or session.name != "mcp-session.json"
            or any(c in str(session) for c in "\r\n\x00")):
        parser.error("请使用项目手记设置中以 mcp-session.json 结尾的本机绝对路径")
    folder = Path.home() / ".config" / "project-journal"
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=folder, delete=False) as out:
        out.write(str(session) + "\n")
    os.replace(out.name, folder / "mcp-session-path")
    print("已保存本机路径。请在项目手记中选择要授权的项目。")


if __name__ == "__main__":
    main()
