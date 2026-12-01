"""Package the local Windows x64 Electron distribution and EchoDrop runtime."""
from pathlib import Path
import shutil
import hashlib
import json
import os
import struct
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
electron = root / "node_modules/electron/dist"
web = root / "apps/web/dist"
output = root / "dist/downloads"

def runtime_files(folder):
    for file in folder.iterdir():
        if file.suffix in {".mjs", ".cjs", ".js", ".html", ".css"} and not any(
            marker in file.name for marker in (".test.", "-smoke", "test-credentials")
        ):
            yield file

def package():
    if sys.platform != "win32" or not (web / "lan/omnidrop.js").is_file():
        raise RuntimeError("Build the Windows web and LAN applications first.")
    required_electron = ("electron.exe", "icudtl.dat", "resources.pak", "snapshot_blob.bin",
                         "v8_context_snapshot.bin", "locales/en-US.pak")
    missing = [name for name in required_electron if not (electron / name).is_file()]
    if missing:
        raise RuntimeError("Electron runtime is incomplete: " + ", ".join(missing))
    required_app = (
        web / "index.html",
        web / "lan/omnidrop.js",
        web / "lan/omnidrop.css",
        root / "apps/desktop/main.cjs",
        root / "experiments/lan-connectivity/server.cjs",
        root / "experiments/lan-connectivity/onboarding-assets.cjs",
        root / "packages/transfer/index.cjs",
        root / "packages/transfer/project-node.mjs",
    )
    missing = [str(file.relative_to(root)) for file in required_app if not file.is_file()]
    if missing:
        raise RuntimeError("Required EchoDrop runtime files are missing: " + ", ".join(missing))
    with (electron / "electron.exe").open("rb") as executable:
        executable.seek(0x3c)
        executable.seek(struct.unpack("<I", executable.read(4))[0])
        if executable.read(6) != b"PE\0\0\x64\x86":
            raise RuntimeError("Windows x64 Electron required.")
    files = [root / "LICENSE", root / "apps/web/src/project-transfer-flow.mjs", root / "scripts/install-fonts.mjs", root / "scripts/font-installer-core.mjs", root / "apps/desktop/nearby-wifi.ps1", root / "apps/desktop/nearby-wifi-bridge.cs"]
    for folder in ("apps/desktop", "packages/core", "packages/transfer", "experiments/lan-connectivity"):
        files.extend(runtime_files(root / folder))
    files.extend((root / "experiments/lan-connectivity/onboarding").glob("*"))
    fonts = root / "apps/web/src/fonts"
    font_list = json.loads((fonts / "installed.json").read_text())["files"]
    lan = web / "lan/omnidrop.css"
    for font in font_list:
        material = (fonts / font["file"]).read_bytes()
        if hashlib.sha256(material).hexdigest() != font["sha256"]:
            raise RuntimeError("Installed font integrity check failed.")
        files.append(fonts / font["file"])
    for name in ["instrumentsans","newsreader","ibmplexmono"]:
        notice = root / "scripts/font-licenses" / (name+"-OFL.txt")
        if b"SIL OPEN FONT LICENSE" not in notice.read_bytes():
            raise RuntimeError("Required redistribution notice missing.")
        files.append(notice)
    metadata = {"fonts":font_list, "assets":[f.name for f in (web/"assets").glob("*.woff2")],
                "lanHash":hashlib.sha256(lan.read_bytes()).hexdigest()}
    files.extend(f for f in web.rglob("*") if "downloads" not in f.relative_to(web).parts)
    for name in ("ggwave", "jsqr", "qrcode-generator"):
        folder = root / "node_modules" / name
        package_file = folder / "package.json"
        if not package_file.is_file():
            raise RuntimeError("Required runtime dependency is missing: " + name)
        package = json.loads(package_file.read_text())
        entry = package.get("main")
        if not entry or not (folder / entry).is_file():
            raise RuntimeError("Runtime dependency entry point is missing: " + name)
        files.extend(f for f in folder.rglob("*") if f.is_file() and not any(
            part.lower() in {"tests", "test", "demo", "examples", ".git"} for part in f.relative_to(folder).parts
        ))
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=output, suffix=".partial", delete=False) as temp:
        target = Path(temp.name)
    try:
        with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
            for f in electron.rglob("*"):
                if f.is_file() and f.name != "default_app.asar":
                    archive.write(f, "EchoDrop.exe" if f.name == "electron.exe" else "Electron-LICENSE.txt" if f.relative_to(electron).as_posix()=="LICENSE" else f.relative_to(electron))
            archive.write(root / "LICENSE", "LICENSE")
            for f in sorted(set(files)):
                if f.is_file():
                    archive.write(f, "resources/app/" + f.relative_to(root).as_posix())
            archive.write(root/"scripts/install-windows.ps1", "Install-EchoDrop.ps1")
            archive.write(root/"scripts/uninstall-windows.ps1", "Uninstall-EchoDrop.ps1")
            archive.write(root/"scripts/portable-bootstrap.cjs", "resources/app/portable.cjs")
            archive.writestr("resources/app/portable-fonts.json",json.dumps(metadata))
            archive.writestr("resources/app/package.json", json.dumps({
                "name":"@echodrop/desktop", "version":"0.0.0", "private":True, "main":"portable.cjs"
            }))
        with zipfile.ZipFile(target, "a", zipfile.ZIP_DEFLATED, compresslevel=3) as archive:
            manifest = []
            for entry in archive.infolist():
                with archive.open(entry) as stream:
                    digest = hashlib.file_digest(stream, "sha256").hexdigest()
                manifest.append({"path":entry.filename, "size":entry.file_size, "sha256":digest})
            archive.writestr("release-files.json",json.dumps(manifest))
        with target.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        name = "EchoDrop-Windows-x64-" + digest[:16] + ".zip"
        os.replace(target, output / name)
        descriptor = output / "windows-x64.json"
        with tempfile.NamedTemporaryFile(mode="w", dir=output, delete=False) as metadata:
            json.dump({"file":name, "sha256":digest}, metadata)
        os.replace(metadata.name, descriptor)
        deploy = web / "downloads"
        deploy.mkdir(exist_ok=True)
        shutil.copy2(output / name, deploy / name)
        shutil.copy2(descriptor, deploy / descriptor.name)
        print(output / name)
    finally:
        target.unlink(missing_ok=True)

if __name__ == "__main__":
    package()
