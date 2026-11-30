"""Copy llama-server + every Homebrew dylib it needs into one folder; relink to @loader_path."""
import os, shutil, subprocess, sys, glob
out = sys.argv[1]
os.makedirs(out, exist_ok=True)
src_bin = os.path.realpath("/opt/homebrew/bin/llama-server")
rpaths = [os.path.realpath("/opt/homebrew/opt/llama.cpp/lib"), os.path.realpath("/opt/homebrew/opt/ggml/lib")]

def deps(f):
    lines = subprocess.run(["otool", "-L", f], capture_output=True, text=True).stdout.splitlines()[1:]
    return [l.strip().split(" (")[0] for l in lines]

def resolve(ref):
    if ref.startswith("@rpath/"):
        for r in rpaths:
            p = os.path.join(r, ref[7:])
            if os.path.exists(p):
                return os.path.realpath(p)
    elif ref.startswith("/opt/homebrew"):
        return os.path.realpath(ref)
    return None

todo = [src_bin] + glob.glob(os.path.realpath("/opt/homebrew/opt/ggml/libexec") + "/*.so")
done = {}
while todo:
    f = todo.pop()
    if f in done:
        continue
    name = "llama-server" if f == src_bin else os.path.basename(f)
    dst = os.path.join(out, name)
    shutil.copy2(f, dst); os.chmod(dst, 0o755)
    done[f] = dst
    for ref in deps(f):
        r = resolve(ref)
        if r:
            todo.append(r)
            # rename references by the ref's own basename (e.g. libggml.1.dylib)
for f, dst in done.items():
    for ref in deps(dst):
        r = resolve(ref) if not ref.startswith("@loader_path") else None
        if r:
            real_name = os.path.basename(r)
            subprocess.run(["install_name_tool", "-change", ref, "@loader_path/" + real_name, dst], stderr=subprocess.DEVNULL)
    if dst.endswith((".dylib", ".so")):
        subprocess.run(["install_name_tool", "-id", "@loader_path/" + os.path.basename(dst), dst], stderr=subprocess.DEVNULL)
    # drop homebrew rpaths
    for line in subprocess.run(["otool", "-l", dst], capture_output=True, text=True).stdout.split("cmd LC_RPATH")[1:]:
        p = line.split("path ")[1].split(" (")[0]
        subprocess.run(["install_name_tool", "-delete_rpath", p, dst], stderr=subprocess.DEVNULL)
    subprocess.run(["codesign", "--force", "-s", "-", dst], stderr=subprocess.DEVNULL)
print("\n".join(sorted(os.listdir(out))))
left = [(os.path.basename(d), r) for d in done.values() for r in deps(d) if "homebrew" in r or r.startswith("@rpath")]
print("REMAINING HOMEBREW REFS:", left)
