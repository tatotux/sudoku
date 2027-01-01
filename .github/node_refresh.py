"""Verify Node releases separately from the job that creates proposal branches."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

KEYS = "https://raw.githubusercontent.com/nodejs/release-keys/aa9c60e03ede6da1e133786ee621a6083b3a5e71/gpg/pubring.kbx"
KEY_HASH = "2d5a087531d38843270f5e42961fb930f67f577d9c99028c05afce1c4e2ffe21"
VERSION = re.compile(r"24\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)", re.ASCII)


def number(pin):
    if not VERSION.fullmatch(pin):
        raise ValueError("Expected a stable Node 24 release")
    return tuple(map(int, pin.split(".")))


def read(url):
    with urlopen(url, timeout=30) as response:
        return response.read()


def latest(current, releases):
    candidates = [r["version"][1:] for r in releases
                  if r.get("lts") == "Krypton" and r["version"].startswith("v")
                  and VERSION.fullmatch(r["version"][1:]) and "linux-x64" in r["files"]]
    if current not in candidates:
        raise ValueError("Pinned runtime absent from the Node 24 LTS release index")
    return max(candidates, key=number)


def verify(version):
    number(version)
    keyring = read(KEYS)
    if hashlib.sha256(keyring).hexdigest() != KEY_HASH:
        raise ValueError("Review the Node release keyring")
    with tempfile.TemporaryDirectory() as tmp:
        keys = Path(tmp) / "release.kbx"
        keys.write_bytes(keyring)
        for file in ("SHASUMS256.txt", "SHASUMS256.txt.sig"):
            (Path(tmp) / file).write_bytes(read(f"https://nodejs.org/dist/v{version}/{file}"))
        subprocess.run(["gpgv", "--keyring", str(keys), "SHASUMS256.txt.sig",
                        "SHASUMS256.txt"], check=True, cwd=tmp)
        manifest = (Path(tmp) / "SHASUMS256.txt").read_text()
        archive = re.escape(f"node-v{version}-linux-x64.tar.xz")
        if not re.search(rf"^[a-f0-9]{{64}} +{archive}$", manifest, re.MULTILINE):
            raise ValueError("Signed manifest does not match the release")


def api(path, data=None):
    request = Request("https://api.github.com/repos/" + os.environ["GITHUB_REPOSITORY"] + "/git/" + path,
                      headers={"Authorization": "Bearer " + os.environ["GITHUB_TOKEN"],
                               "Content-Type": "application/json"},
                      data=json.dumps(data).encode() if data else None)
    return json.loads(read(request))


def propose(current, version):
    if number(version) <= number(current):
        raise ValueError("Only newer Node 24 releases can be proposed")
    base = os.environ["GITHUB_SHA"]
    if api("ref/heads/main")["object"]["sha"] != base:
        raise ValueError("Main changed during verification. Run again.")
    branch = f"maintenance/node-{version}-{base[:10]}"
    title = f"Update the Node 24 LTS pin to {version}"
    # Use a single file on the trusted main tree. Never update an existing ref.
    tree = api("trees", {"base_tree": api("commits/" + base)["tree"]["sha"], "tree": [
        {"path": ".node-version", "type": "blob", "mode": "100644", "content": version + "\n"}
    ]})["sha"]
    try:
        existing = api("ref/heads/" + branch)["object"]["sha"]
    except HTTPError as exc:
        if exc.code != 404:
            raise
        commit = api("commits", {"message": title, "tree": tree, "parents": [base]})
        api("refs", {"ref": "refs/heads/" + branch, "sha": commit["sha"]})
    else:
        commit = api("commits/" + existing)
        if commit["tree"]["sha"] != tree or [p["sha"] for p in commit["parents"]] != [base]:
            raise ValueError("Existing proposal branch changed. Review manually.")
    body = (f"Move .node-version from {current} to {version}. Verified the signed Node release "
            f"manifest. https://nodejs.org/dist/v{version}/SHASUMS256.txt\n\n"
            "Review the one-file diff and check CI before merging.")
    repo = os.environ["GITHUB_REPOSITORY"]
    link = f"https://github.com/{repo}/compare/main...{branch}?" + urlencode(
        {"quick_pull": "1", "title": title, "body": body})
    return f"[Review and open the Node {version} pull request]({link})"


if __name__ == "__main__":
    current = Path(".node-version").read_text().strip()
    number(current)
    if sys.argv[1] == "verify":
        version = latest(current, json.loads(read("https://nodejs.org/dist/index.json")))
        note = f"Node {current} is current on the 24 LTS line."
        if version != current:
            verify(version)
            with open(os.environ["GITHUB_OUTPUT"], "a") as out:
                print(f"version={version}", file=out)
            note = f"Verified Node {version}. See the proposal job to open the pull request."
    elif sys.argv[1] == "propose":
        note = propose(current, os.environ["VERSION"])
    else:
        raise ValueError("Unknown command")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as out:
        print(note, file=out)
    print(note)
