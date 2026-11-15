#!/usr/bin/env python3
"""把构建产物发布进 static-deploy 的 /res/handscroll/ 分发区。

本地与 CI 共用同一条路径，避免「CI 里能跑、本机不会发」的漂移：

  python3 tools/ci/publish.py --res /res --zip .output/handscroll-1.0.0-chrome.zip \
      --notes-file CHANGELOG.md --install-file tools/ci/INSTALL.md

顺序（有依赖，别调）：
  1. 校验 zip 与包内 manifest.json，版本只从包里读（不读 git tag / 仓库版本）
  2. 拷 zip、写 sha256、拷 INSTALL.md
  3. 写 /res/handscroll/manifest.json 卡片（含带 command 的 link）
  4. refresh_res_manifest.py 刷 version / updated_at + /res 总表
  5. write_version_endpoint.py 写 version.json / version.txt
  6. （CI 里另有 smoke_check.sh 从 HTTP 入口拉回验一遍）

重复执行幂等；已有 links 字段不会被覆盖。
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import refresh_res_manifest as res_manifest

ID = "handscroll"
ZIP_NAME = "handscroll-release.zip"
ORIGIN = "http://100.64.0.88:8088"
COMMAND = (
    "iwr %s/res/handscroll/%s -OutFile \"$env:TEMP\\hs.zip\"; "
    'Expand-Archive "$env:TEMP\\hs.zip" -DestinationPath "$env:LOCALAPPDATA\\handscroll" -Force'
) % (ORIGIN, ZIP_NAME)
DESCRIPTION = (
    "长卷 handscroll：整页 / 框选长截图与本地录制，同一个框出两种产物。"
    "所有内容只在浏览器里处理，不上传。官方商店没有此版本，必须用「解压 + 开发者模式」加载。"
)


def fail(message):
    print("错误: %s" % message, file=sys.stderr)
    raise SystemExit(1)


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def run(args):
    cmd = [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), args[0])] + args[1:]
    print("+ " + " ".join(cmd))
    subprocess.run(cmd, check=True)


def main():
    ap = argparse.ArgumentParser(description="发布长卷分发包到 /res/<id>/")
    ap.add_argument("--res", required=True, help="/res 挂载点（本地可用临时目录模拟）")
    ap.add_argument("--zip", required=True, help="构建产物的 zip 路径")
    ap.add_argument("--notes-file", default="CHANGELOG.md")
    ap.add_argument("--install-file", default="tools/ci/INSTALL.md")
    ap.add_argument("--id", default=ID)
    a = ap.parse_args()

    if not os.path.isfile(a.zip):
        fail("构建产物不存在: %s（先跑 npm run zip）" % a.zip)
    try:
        with zipfile.ZipFile(a.zip) as zf:
            version = str(json.loads(zf.read("manifest.json").decode("utf-8"))["version"])
    except (KeyError, ValueError, zipfile.BadZipFile, UnicodeDecodeError) as exc:
        fail("%s 不是有效的扩展包: %s" % (a.zip, exc))
    import re

    if not re.match(r"^v?\d+(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?$", version.lstrip("vV")):
        fail("包内版本形态不认识: %r" % version)
    tag = "v" + version.lstrip("vV")

    pkg_dir = os.path.join(a.res, a.id)
    os.makedirs(pkg_dir, exist_ok=True)

    # 2. 拷包 + sha256 + 安装说明
    target_zip = os.path.join(pkg_dir, ZIP_NAME)
    shutil.copyfile(a.zip, target_zip)
    digest = sha256(target_zip)
    res_manifest.atomic_write(target_zip + ".sha256", "%s  %s\n" % (digest, ZIP_NAME))
    if os.path.isfile(a.install_file):
        shutil.copyfile(a.install_file, os.path.join(pkg_dir, "INSTALL.md"))
    else:
        print("警告: 安装说明不存在，未拷贝: %s" % a.install_file, file=sys.stderr)

    # 3. 分发包卡片：保留手工维护的 links，只补缺失项
    frag_path = os.path.join(pkg_dir, "manifest.json")
    frag = {}
    if os.path.exists(frag_path):
        with open(frag_path, encoding="utf-8") as fh:
            frag = json.load(fh)
    frag["id"] = a.id
    frag["name"] = "长卷 · handscroll"
    frag["description"] = DESCRIPTION
    links = frag.setdefault("links", [])
    if not any(isinstance(x, dict) and x.get("command") for x in links):
        links.insert(0, {"label": "一行安装 / 升级命令（PowerShell，复制后粘贴执行）", "command": COMMAND})
    for path, label in [
        ("/res/%s/INSTALL.md" % a.id, "安装与升级说明"),
        ("/res/%s/%s" % (a.id, ZIP_NAME), "Chromium 扩展包（zip）"),
        ("/res/%s/version.json" % a.id, "版本查询接口（version.json，version.txt 供 curl）"),
    ]:
        if not any(isinstance(x, dict) and x.get("path") == path for x in links):
            links.append({"label": label, "path": path})
    res_manifest.atomic_dump(frag, frag_path)

    # 4. 刷 version / updated_at + /res 总表
    run(
        [
            "refresh_res_manifest.py",
            "--res",
            a.res,
            "--id",
            a.id,
            "--version",
            tag,
            "--description",
            DESCRIPTION,
        ]
    )

    # 5. 版本端点
    endpoint = ["write_version_endpoint.py", "--res", a.res, "--id", a.id]
    if os.path.isfile(a.notes_file):
        endpoint += ["--notes-file", a.notes_file]
    run(endpoint)

    print("published: %s -> %s (%s)" % (a.zip, pkg_dir, tag))


if __name__ == "__main__":
    main()
